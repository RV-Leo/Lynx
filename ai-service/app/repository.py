import json
from pathlib import Path
from typing import Optional, Protocol
import psycopg
from psycopg.rows import dict_row

from .chunker import parse_markdown_document
from .embeddings import cosine_similarity, embed_text, keyword_overlap_score
from .models import (
    ChunkRecord,
    DocumentDetail,
    DocumentSummary,
    LogisticsIncidentRecord,
    LogisticsMetricRecord,
    LogisticsSummary,
    OrderRecord,
    SourceCitation,
)


class DatabaseUnavailableError(RuntimeError):
    """Error lanzado cuando PostgreSQL no está accesible."""


class DataRepository(Protocol):
    """Interfaz común para acceso a documentos, pedidos y métricas."""

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        ...

    def search_chunks(self, query: str, top_k: int = 4) -> list[SourceCitation]:
        ...

    def get_order(self, code: str) -> Optional[OrderRecord]:
        ...

    def get_logistics_summary(self) -> LogisticsSummary:
        ...

    def list_documents(self) -> list[DocumentSummary]:
        ...

    def get_document(self, slug: str) -> Optional[DocumentDetail]:
        ...


def _format_vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _hybrid_score(query: str, vector_sim: float, section_title: str, content: str) -> float:
    content_lexical = keyword_overlap_score(query, content)
    title_lexical = keyword_overlap_score(query, section_title)
    lexical = min(1.0, content_lexical + 0.35 * title_lexical)
    return round(min(1.0, 0.40 * vector_sim + 0.60 * lexical), 4)


class PostgresRepository:
    """Repositorio conectado a PostgreSQL + pgvector."""

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def _connect(self) -> psycopg.Connection:
        try:
            return psycopg.connect(self.database_url, connect_timeout=3, row_factory=dict_row)
        except Exception as exc:
            raise DatabaseUnavailableError(f"No se pudo conectar a PostgreSQL: {exc}") from exc

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        try:
            with self._connect() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) AS total FROM document_chunks")
                    row = cur.fetchone()
                    count = int(row["total"]) if row else 0
            return True, count, None
        except DatabaseUnavailableError as exc:
            return False, 0, str(exc)
        except Exception as exc:
            return False, 0, str(exc)

    def search_chunks(self, query: str, top_k: int = 4) -> list[SourceCitation]:
        query_vec = _format_vector_literal(embed_text(query))
        sql = """
            SELECT
                d.slug AS document_slug,
                d.title AS document_title,
                dc.section_title,
                dc.content,
                1 - (dc.embedding <=> %s::vector) AS vector_sim
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            ORDER BY dc.embedding <=> %s::vector ASC
            LIMIT %s
        """
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (query_vec, query_vec, max(top_k * 3, 12)))
                rows = cur.fetchall()

        scored: list[SourceCitation] = []
        for row in rows:
            vec_sim = max(0.0, min(1.0, float(row["vector_sim"] or 0.0)))
            score = _hybrid_score(query, vec_sim, row["section_title"], row["content"])
            scored.append(
                SourceCitation(
                    document_slug=row["document_slug"],
                    document_title=row["document_title"],
                    section_title=row["section_title"],
                    score=score,
                    excerpt=row["content"],
                )
            )

        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def get_order(self, code: str) -> Optional[OrderRecord]:
        normalized_code = code.strip().upper()
        sql = """
            SELECT code, customer_alias, status, district, items, total_pen,
                   estimated_delivery, last_update, tracking_note
            FROM orders
            WHERE code = %s
        """
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (normalized_code,))
                row = cur.fetchone()
        if not row:
            return None
        return OrderRecord(
            code=row["code"],
            customer_alias=row["customer_alias"],
            status=row["status"],
            district=row["district"],
            items=row["items"] or [],
            total_pen=float(row["total_pen"]),
            estimated_delivery=row["estimated_delivery"],
            last_update=row["last_update"],
            tracking_note=row["tracking_note"],
        )

    def get_logistics_summary(self) -> LogisticsSummary:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT metric_date, pending_orders, in_transit_orders, delayed_orders,
                           delivered_today, open_incidents, on_time_rate, notes
                    FROM logistics_metrics
                    ORDER BY metric_date DESC
                    LIMIT 1
                    """
                )
                metric_row = cur.fetchone()

                cur.execute(
                    """
                    SELECT id, order_code, category, severity, status, summary, reported_at
                    FROM logistics_incidents
                    ORDER BY reported_at DESC, id DESC
                    LIMIT 5
                    """
                )
                incident_rows = cur.fetchall()

        latest = (
            LogisticsMetricRecord(
                metric_date=metric_row["metric_date"],
                pending_orders=metric_row["pending_orders"],
                in_transit_orders=metric_row["in_transit_orders"],
                delayed_orders=metric_row["delayed_orders"],
                delivered_today=metric_row["delivered_today"],
                open_incidents=metric_row["open_incidents"],
                on_time_rate=float(metric_row["on_time_rate"]),
                notes=metric_row["notes"],
            )
            if metric_row
            else None
        )
        incidents = [LogisticsIncidentRecord(**row) for row in incident_rows]
        return LogisticsSummary(latest_metric=latest, recent_incidents=incidents)

    def list_documents(self) -> list[DocumentSummary]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT slug, title, category, is_demo
                    FROM documents
                    ORDER BY slug ASC
                    """
                )
                rows = cur.fetchall()
        return [DocumentSummary(**row) for row in rows]

    def get_document(self, slug: str) -> Optional[DocumentDetail]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT slug, title, category, is_demo, content
                    FROM documents
                    WHERE slug = %s
                    """,
                    (slug,),
                )
                row = cur.fetchone()
        return DocumentDetail(**row) if row else None


class InMemoryRepository:
    """Repositorio en memoria cargado desde data/ para pruebas y evaluación local."""

    def __init__(self, data_dir: str) -> None:
        base = Path(data_dir)
        self.documents: dict[str, DocumentDetail] = {}
        self.chunks: list[ChunkRecord] = []
        self.orders: dict[str, OrderRecord] = {}
        self.logistics = LogisticsSummary()

        docs_dir = base / "documents"
        if docs_dir.exists():
            for md_file in sorted(docs_dir.glob("*.md")):
                doc, doc_chunks = parse_markdown_document(md_file)
                self.documents[doc.slug] = doc
                self.chunks.extend(doc_chunks)

        orders_file = base / "seeds" / "orders.json"
        if orders_file.exists():
            raw_orders = json.loads(orders_file.read_text(encoding="utf-8"))
            for item in raw_orders:
                order = OrderRecord(**item)
                self.orders[order.code.upper()] = order

        metrics_file = base / "seeds" / "logistics_metrics.json"
        if metrics_file.exists():
            raw_metrics = json.loads(metrics_file.read_text(encoding="utf-8"))
            daily = raw_metrics.get("daily_metrics", [])
            latest = LogisticsMetricRecord(**daily[0]) if daily else None
            incidents = [
                LogisticsIncidentRecord(id=idx + 1, **inc)
                for idx, inc in enumerate(raw_metrics.get("incidents", []))
            ]
            self.logistics = LogisticsSummary(latest_metric=latest, recent_incidents=incidents)

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        return True, len(self.chunks), None

    def search_chunks(self, query: str, top_k: int = 4) -> list[SourceCitation]:
        query_vec = embed_text(query)
        scored: list[SourceCitation] = []
        for chunk in self.chunks:
            vec_sim = cosine_similarity(query_vec, chunk.embedding)
            score = _hybrid_score(query, vec_sim, chunk.section_title, chunk.content)
            scored.append(
                SourceCitation(
                    document_slug=chunk.document_slug,
                    document_title=chunk.document_title,
                    section_title=chunk.section_title,
                    score=score,
                    excerpt=chunk.content,
                )
            )
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def get_order(self, code: str) -> Optional[OrderRecord]:
        return self.orders.get(code.strip().upper())

    def get_logistics_summary(self) -> LogisticsSummary:
        return self.logistics

    def list_documents(self) -> list[DocumentSummary]:
        return [
            DocumentSummary(
                slug=doc.slug,
                title=doc.title,
                category=doc.category,
                is_demo=doc.is_demo,
            )
            for doc in self.documents.values()
        ]

    def get_document(self, slug: str) -> Optional[DocumentDetail]:
        return self.documents.get(slug)
