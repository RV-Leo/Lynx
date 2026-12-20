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
    DocumentPage,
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
                dc.id AS chunk_id,
                d.slug AS document_slug,
                d.title AS document_title,
                dc.section_title,
                dc.content,
                dc.page_number,
                1 - (dc.embedding <=> %s::vector) AS vector_sim
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE d.status = 'listo'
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
                    page_number=int(row["page_number"] or 1),
                    chunk_id=int(row["chunk_id"]) if row["chunk_id"] is not None else None,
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
                    SELECT id, slug, title, category, is_demo, status, page_count,
                           filename, updated_at, error_message
                    FROM documents
                    ORDER BY updated_at DESC, slug ASC
                    """
                )
                rows = cur.fetchall()
        return [DocumentSummary(**row) for row in rows]

    def get_document(self, slug: str) -> Optional[DocumentDetail]:
        return self.get_document_ref(slug)

    def get_document_ref(self, ref: str) -> Optional[DocumentDetail]:
        with self._connect() as conn:
            with conn.cursor() as cur:
                if str(ref).isdigit():
                    cur.execute(
                        """
                        SELECT id, slug, title, category, is_demo, status, page_count,
                               filename, updated_at, error_message, content, pages
                        FROM documents
                        WHERE id = %s
                        """,
                        (int(ref),),
                    )
                else:
                    cur.execute(
                        """
                        SELECT id, slug, title, category, is_demo, status, page_count,
                               filename, updated_at, error_message, content, pages
                        FROM documents
                        WHERE slug = %s
                        """,
                        (ref,),
                    )
                row = cur.fetchone()
        if not row:
            return None
        pages = [DocumentPage(**page) for page in (row["pages"] or [])]
        payload = dict(row)
        payload["pages"] = pages
        return DocumentDetail(**payload)

    def save_indexed_document(
        self,
        doc: DocumentDetail,
        chunks: list[ChunkRecord],
        *,
        storage_path: Optional[str] = None,
        replace_id: Optional[int] = None,
    ) -> DocumentDetail:
        from psycopg.types.json import Jsonb

        pages_payload = [page.model_dump() for page in doc.pages]
        with self._connect() as conn:
            with conn.cursor() as cur:
                if replace_id is not None:
                    cur.execute(
                        """
                        UPDATE documents SET
                            title = %s,
                            category = %s,
                            content = %s,
                            status = %s,
                            page_count = %s,
                            filename = %s,
                            error_message = %s,
                            storage_path = %s,
                            pages = %s,
                            updated_at = NOW()
                        WHERE id = %s
                        RETURNING id, slug
                        """,
                        (
                            doc.title,
                            doc.category,
                            doc.content,
                            doc.status,
                            doc.page_count,
                            doc.filename,
                            doc.error_message,
                            storage_path,
                            Jsonb(pages_payload),
                            replace_id,
                        ),
                    )
                    updated = cur.fetchone()
                    if not updated:
                        return None  # type: ignore[return-value]
                    doc_id = int(updated["id"])
                    doc.slug = updated["slug"]
                    doc.id = doc_id
                else:
                    cur.execute(
                        """
                        INSERT INTO documents
                            (slug, title, category, is_demo, content, status, page_count,
                             filename, error_message, storage_path, pages)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            doc.slug,
                            doc.title,
                            doc.category,
                            doc.is_demo,
                            doc.content,
                            doc.status,
                            doc.page_count,
                            doc.filename,
                            doc.error_message,
                            storage_path,
                            Jsonb(pages_payload),
                        ),
                    )
                    doc_id = int(cur.fetchone()["id"])
                    doc.id = doc_id

                cur.execute("DELETE FROM document_chunks WHERE document_id = %s", (doc_id,))
                for chunk in chunks:
                    cur.execute(
                        """
                        INSERT INTO document_chunks
                            (document_id, section_title, chunk_index, content, embedding, metadata, page_number)
                        VALUES (%s, %s, %s, %s, %s::vector, %s, %s)
                        RETURNING id
                        """,
                        (
                            doc_id,
                            chunk.section_title,
                            chunk.chunk_index,
                            chunk.content,
                            _format_vector_literal(chunk.embedding),
                            Jsonb(chunk.metadata),
                            chunk.page_number,
                        ),
                    )
                    chunk.chunk_id = int(cur.fetchone()["id"])
            conn.commit()
        return self.get_document_ref(str(doc.id)) or doc

    def delete_document(self, ref: str) -> bool:
        with self._connect() as conn:
            with conn.cursor() as cur:
                if str(ref).isdigit():
                    cur.execute("DELETE FROM documents WHERE id = %s RETURNING id", (int(ref),))
                else:
                    cur.execute("DELETE FROM documents WHERE slug = %s RETURNING id", (ref,))
                deleted = cur.fetchone()
            conn.commit()
        return deleted is not None

    def record_query_trace(
        self,
        question: str,
        chunk_ids: list[int],
        answer: str,
        model: str,
        latency_ms: int,
    ) -> None:
        from psycopg.types.json import Jsonb

        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO query_traces (question, chunk_ids, answer, model, latency_ms)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (question, Jsonb(chunk_ids), answer, model, latency_ms),
                )
            conn.commit()


class InMemoryRepository:
    """Repositorio en memoria cargado desde data/ para pruebas y evaluación local."""

    def __init__(self, data_dir: str) -> None:
        base = Path(data_dir)
        self.documents: dict[str, DocumentDetail] = {}
        self.documents_by_id: dict[int, DocumentDetail] = {}
        self.chunks: list[ChunkRecord] = []
        self.orders: dict[str, OrderRecord] = {}
        self.logistics = LogisticsSummary()
        self.traces: list[dict] = []
        self._next_doc_id = 1
        self._next_chunk_id = 1

        docs_dir = base / "documents"
        if docs_dir.exists():
            for md_file in sorted(docs_dir.glob("*.md")):
                doc, doc_chunks = parse_markdown_document(md_file)
                self._store_document(doc, doc_chunks)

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
            doc = self.documents.get(chunk.document_slug)
            if doc is not None and doc.status != "listo":
                continue
            scored.append(
                SourceCitation(
                    document_slug=chunk.document_slug,
                    document_title=chunk.document_title,
                    section_title=chunk.section_title,
                    score=score,
                    excerpt=chunk.content,
                    page_number=chunk.page_number,
                    chunk_id=chunk.chunk_id,
                )
            )
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def get_order(self, code: str) -> Optional[OrderRecord]:
        return self.orders.get(code.strip().upper())

    def get_logistics_summary(self) -> LogisticsSummary:
        return self.logistics

    def list_documents(self) -> list[DocumentSummary]:
        ordered = sorted(self.documents.values(), key=lambda doc: (-(doc.id or 0), doc.slug))
        return [
            DocumentSummary(
                id=doc.id,
                slug=doc.slug,
                title=doc.title,
                category=doc.category,
                is_demo=doc.is_demo,
                status=doc.status,
                page_count=doc.page_count,
                filename=doc.filename,
                updated_at=doc.updated_at,
                error_message=doc.error_message,
            )
            for doc in ordered
        ]

    def get_document(self, slug: str) -> Optional[DocumentDetail]:
        return self.get_document_ref(slug)

    def get_document_ref(self, ref: str) -> Optional[DocumentDetail]:
        if str(ref).isdigit() and int(ref) in self.documents_by_id:
            return self.documents_by_id[int(ref)]
        return self.documents.get(ref)

    def _store_document(self, doc: DocumentDetail, chunks: list[ChunkRecord]) -> DocumentDetail:
        from datetime import datetime, timezone

        if not doc.id:
            doc.id = self._next_doc_id
            self._next_doc_id += 1
        else:
            self._next_doc_id = max(self._next_doc_id, doc.id + 1)
        doc.updated_at = datetime.now(timezone.utc)
        self.documents[doc.slug] = doc
        self.documents_by_id[doc.id] = doc
        self.chunks = [chunk for chunk in self.chunks if chunk.document_slug != doc.slug]
        for chunk in chunks:
            if chunk.chunk_id is None:
                chunk.chunk_id = self._next_chunk_id
                self._next_chunk_id += 1
            chunk.document_slug = doc.slug
            self.chunks.append(chunk)
        return doc

    def save_indexed_document(
        self,
        doc: DocumentDetail,
        chunks: list[ChunkRecord],
        *,
        storage_path: Optional[str] = None,
        replace_id: Optional[int] = None,
    ) -> DocumentDetail:
        del storage_path
        if replace_id is not None:
            current = self.documents_by_id.get(replace_id)
            if current is None:
                raise KeyError(replace_id)
            self.documents.pop(current.slug, None)
            doc.id = current.id
            doc.slug = current.slug
            doc.is_demo = current.is_demo
        elif doc.slug in self.documents:
            doc.slug = f"{doc.slug}-{self._next_doc_id}"
        return self._store_document(doc, chunks)

    def delete_document(self, ref: str) -> bool:
        doc = self.get_document_ref(ref)
        if doc is None:
            return False
        self.documents.pop(doc.slug, None)
        self.documents_by_id.pop(doc.id, None)
        self.chunks = [chunk for chunk in self.chunks if chunk.document_slug != doc.slug]
        return True

    def record_query_trace(
        self,
        question: str,
        chunk_ids: list[int],
        answer: str,
        model: str,
        latency_ms: int,
    ) -> None:
        self.traces.append(
            {
                "question": question,
                "chunk_ids": chunk_ids,
                "answer": answer,
                "model": model,
                "latency_ms": latency_ms,
            }
        )
