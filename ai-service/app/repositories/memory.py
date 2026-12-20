from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Optional

from ..chunker import parse_markdown_document
from ..embeddings import cosine_similarity, embed_text
from ..models import (
    ChunkRecord,
    DocumentDetail,
    DocumentSummary,
    LogisticsIncidentRecord,
    LogisticsMetricRecord,
    LogisticsSummary,
    OrderRecord,
    SourceCitation,
)
from .base import _hybrid_score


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
