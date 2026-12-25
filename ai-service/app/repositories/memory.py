from datetime import date, datetime, timezone
import json
from pathlib import Path
import random
from typing import Optional
from uuid import uuid4

from ..chunker import parse_markdown_document
from ..config import settings
from ..embeddings import cosine_similarity, embed_text_configurable
from ..models import (
    ChunkRecord,
    ClaimRecord,
    DocumentDetail,
    DocumentSummary,
    DocumentVersionSummary,
    LogisticsIncidentRecord,
    LogisticsMetricRecord,
    LogisticsSummary,
    OrderRecord,
    SourceCitation,
    TenantSettings,
    ToolExecutionRecord,
)
from ..privacy import mask_pii_dict, mask_pii_text
from .base import _hybrid_score

DEFAULT_TENANT_ID = "00000000-0000-4000-8000-000000000001"


class InMemoryRepository:
    """Repositorio multi-tenant en memoria cargado desde data/ para pruebas y evaluación local."""

    def __init__(self, data_dir: str) -> None:
        base = Path(data_dir)
        self.tenants: dict[str, TenantSettings] = {}
        self.documents: dict[tuple[str, str], DocumentDetail] = {}
        self.documents_by_id: dict[str, DocumentDetail] = {}
        self.versions_by_doc: dict[str, list[DocumentVersionSummary]] = {}
        self.chunks: list[tuple[str, ChunkRecord, bool]] = []  # (tenant_id, chunk, is_active)
        self.orders: dict[tuple[str, str], OrderRecord] = {}
        self.incidents: dict[str, list[LogisticsIncidentRecord]] = {}
        self.claims: dict[str, list[ClaimRecord]] = {}
        self.traces: list[dict] = []
        self.tool_logs: list[dict] = []
        self._next_doc_id = 1
        self._next_chunk_id = 1

        tenant_file = base / "seeds" / "tenant.json"
        if tenant_file.exists():
            raw_tenant = json.loads(tenant_file.read_text(encoding="utf-8"))
            tenant = TenantSettings(**{k: v for k, v in raw_tenant.items() if k in TenantSettings.model_fields})
            self.default_tenant_id = tenant.id
        else:
            tenant = TenantSettings(
                id=DEFAULT_TENANT_ID,
                slug="brava-tech-hogar",
                name="Brava Tech & Hogar",
                public_key="pk_demo_brava_2026",
            )
            self.default_tenant_id = tenant.id
        self.tenants[tenant.id] = tenant
        self.incidents[tenant.id] = []
        self.claims[tenant.id] = []

        docs_dir = base / "documents"
        if docs_dir.exists():
            for md_file in sorted(docs_dir.glob("*.md")):
                doc, doc_chunks = parse_markdown_document(md_file)
                doc.tenant_id = tenant.id
                self._store_document(doc, doc_chunks, tenant_id=tenant.id)

        orders_file = base / "seeds" / "orders.json"
        if orders_file.exists():
            raw_orders = json.loads(orders_file.read_text(encoding="utf-8"))
            for item in raw_orders:
                order = OrderRecord(**item, tenant_id=tenant.id, id=str(uuid4()))
                self.orders[(tenant.id, order.code.upper())] = order

        metrics_file = base / "seeds" / "logistics_metrics.json"
        if metrics_file.exists():
            raw_metrics = json.loads(metrics_file.read_text(encoding="utf-8"))
            self.incidents[tenant.id] = [
                LogisticsIncidentRecord(id=idx + 1, **inc)
                for idx, inc in enumerate(raw_metrics.get("incidents", []))
            ]

        claims_file = base / "seeds" / "claims.json"
        if claims_file.exists():
            raw_claims = json.loads(claims_file.read_text(encoding="utf-8"))
            self.claims[tenant.id] = [ClaimRecord(id=str(uuid4()), **c) for c in raw_claims]

    def _tid(self, tenant_id: Optional[str]) -> str:
        return tenant_id or self.default_tenant_id

    def register_tenant(self, tenant: TenantSettings) -> None:
        self.tenants[tenant.id] = tenant
        self.incidents.setdefault(tenant.id, [])
        self.claims.setdefault(tenant.id, [])

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        active_chunks = sum(1 for _, _, active in self.chunks if active)
        return True, active_chunks, None

    def get_tenant_settings(self, tenant_id: Optional[str] = None) -> Optional[TenantSettings]:
        return self.tenants.get(self._tid(tenant_id))

    def search_chunks(
        self, query: str, top_k: int = 5, tenant_id: Optional[str] = None
    ) -> list[SourceCitation]:
        tid = self._tid(tenant_id)
        query_vec, _ = embed_text_configurable(
            query,
            provider=settings.embedding_provider,
            model=settings.embedding_model,
            api_key=settings.embedding_api_key,
        )
        scored: list[SourceCitation] = []
        for c_tid, chunk, is_active in self.chunks:
            if c_tid != tid or not is_active:
                continue
            doc = self.documents.get((tid, chunk.document_slug))
            if doc is not None and doc.status != "listo":
                continue
            vec_sim = cosine_similarity(query_vec, chunk.embedding)
            score = _hybrid_score(query, vec_sim, chunk.section_title, chunk.content)
            scored.append(
                SourceCitation(
                    document_slug=chunk.document_slug,
                    document_title=chunk.document_title,
                    section_title=chunk.section_title,
                    score=score,
                    excerpt=chunk.content,
                    page_number=chunk.page_number,
                    chunk_id=chunk.chunk_id,
                    version_number=chunk.version_number,
                )
            )
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def get_order(self, code: str, tenant_id: Optional[str] = None) -> Optional[OrderRecord]:
        tid = self._tid(tenant_id)
        return self.orders.get((tid, code.strip().upper()))

    def list_orders(self, tenant_id: Optional[str] = None) -> list[OrderRecord]:
        tid = self._tid(tenant_id)
        return [ord_rec for (o_tid, _), ord_rec in self.orders.items() if o_tid == tid]

    def get_logistics_summary(self, tenant_id: Optional[str] = None) -> LogisticsSummary:
        tid = self._tid(tenant_id)
        orders = self.list_orders(tid)
        incidents = self.incidents.get(tid, [])
        if not orders and not incidents:
            return LogisticsSummary(latest_metric=None, recent_incidents=[])

        pending = sum(1 for o in orders if o.status in ("recibido", "en_preparacion", "listo_para_retiro"))
        in_transit = sum(1 for o in orders if o.status in ("despachado", "en_ruta"))
        delayed = sum(1 for o in orders if o.status in ("retrasado", "incidencia_reportada"))
        delivered = sum(1 for o in orders if o.status == "entregado")
        open_inc = sum(1 for i in incidents if i.status in ("abierta", "en_revision"))
        active_total = max(1, len([o for o in orders if o.status != "cancelado"]))
        on_time = round(((active_total - delayed) / active_total) * 100.0, 1)

        latest = LogisticsMetricRecord(
            metric_date=date.today(),
            pending_orders=pending,
            in_transit_orders=in_transit,
            delayed_orders=delayed,
            delivered_today=delivered,
            open_incidents=open_inc,
            on_time_rate=on_time,
            notes=f"Indicadores calculados en tiempo real sobre {len(orders)} pedidos registrados.",
        )
        return LogisticsSummary(latest_metric=latest, recent_incidents=incidents[:10])

    def list_documents(
        self, tenant_id: Optional[str] = None, include_archived: bool = True
    ) -> list[DocumentSummary]:
        tid = self._tid(tenant_id)
        docs = [d for (d_tid, _), d in self.documents.items() if d_tid == tid]
        if not include_archived:
            docs = [d for d in docs if d.status != "archivado"]
        docs.sort(key=lambda doc: (str(doc.updated_at or ""), doc.slug), reverse=True)
        return [
            DocumentSummary(
                id=doc.id,
                tenant_id=doc.tenant_id,
                slug=doc.slug,
                title=doc.title,
                category=doc.category,
                is_demo=doc.is_demo,
                status=doc.status,
                page_count=doc.page_count,
                filename=doc.filename,
                version_number=doc.version_number,
                effective_date=doc.effective_date,
                storage_backend=doc.storage_backend,
                updated_at=doc.updated_at,
                archived_at=doc.archived_at,
                error_message=doc.error_message,
            )
            for doc in docs
        ]

    def get_document(self, slug: str, tenant_id: Optional[str] = None) -> Optional[DocumentDetail]:
        return self.get_document_ref(slug, tenant_id=tenant_id)

    def get_document_ref(self, ref: str, tenant_id: Optional[str] = None) -> Optional[DocumentDetail]:
        tid = self._tid(tenant_id)
        doc = self.documents_by_id.get(str(ref))
        if doc and doc.tenant_id == tid:
            doc.versions = self.versions_by_doc.get(str(doc.id), [])
            return doc
        doc = self.documents.get((tid, ref))
        if doc:
            doc.versions = self.versions_by_doc.get(str(doc.id), [])
            return doc
        return None

    def get_document_versions(
        self, ref: str, tenant_id: Optional[str] = None
    ) -> list[DocumentVersionSummary]:
        doc = self.get_document_ref(ref, tenant_id=tenant_id)
        if not doc:
            return []
        return list(self.versions_by_doc.get(str(doc.id), []))

    def _store_document(
        self,
        doc: DocumentDetail,
        chunks: list[ChunkRecord],
        *,
        tenant_id: str,
        storage_path: Optional[str] = None,
        storage_backend: str = "local",
    ) -> DocumentDetail:
        doc.tenant_id = tenant_id
        doc.storage_backend = storage_backend
        if not doc.id or str(doc.id) == "0":
            doc.id = str(self._next_doc_id)
            self._next_doc_id += 1
        doc_key = str(doc.id)
        doc.updated_at = datetime.now(timezone.utc)

        # Archivar versiones previas y desactivar sus fragmentos
        prev_versions = self.versions_by_doc.get(doc_key, [])
        for v in prev_versions:
            if v.status == "vigente":
                v.status = "archivada"
        next_version_num = max((v.version_number for v in prev_versions), default=0) + 1
        doc.version_number = next_version_num

        ver_summary = DocumentVersionSummary(
            id=str(uuid4()),
            version_number=next_version_num,
            status="vigente",
            title=doc.title,
            filename=doc.filename,
            page_count=doc.page_count,
            effective_date=doc.effective_date,
            storage_path=storage_path,
            created_at=doc.updated_at,
        )
        prev_versions.insert(0, ver_summary)
        self.versions_by_doc[doc_key] = prev_versions
        doc.versions = list(prev_versions)

        self.documents[(tenant_id, doc.slug)] = doc
        self.documents_by_id[doc_key] = doc

        updated_chunks: list[tuple[str, ChunkRecord, bool]] = []
        for c_tid, ch, is_active in self.chunks:
            if c_tid == tenant_id and ch.document_slug == doc.slug:
                updated_chunks.append((c_tid, ch, False))
            else:
                updated_chunks.append((c_tid, ch, is_active))
        self.chunks = updated_chunks

        for chunk in chunks:
            chunk.chunk_id = self._next_chunk_id
            self._next_chunk_id += 1
            chunk.document_slug = doc.slug
            chunk.version_number = next_version_num
            self.chunks.append((tenant_id, chunk, True))
        return doc

    def save_indexed_document(
        self,
        doc: DocumentDetail,
        chunks: list[ChunkRecord],
        *,
        tenant_id: Optional[str] = None,
        storage_path: Optional[str] = None,
        storage_backend: str = "local",
        replace_id: Optional[str] = None,
    ) -> DocumentDetail:
        tid = self._tid(tenant_id)
        if replace_id is not None:
            current = self.get_document_ref(str(replace_id), tenant_id=tid)
            if current is None:
                raise KeyError(replace_id)
            self.documents.pop((tid, current.slug), None)
            doc.id = current.id
            doc.slug = current.slug
            doc.is_demo = current.is_demo
        elif (tid, doc.slug) in self.documents:
            doc.slug = f"{doc.slug}-{self._next_doc_id}"
        return self._store_document(
            doc, chunks, tenant_id=tid, storage_path=storage_path, storage_backend=storage_backend
        )

    def archive_document(
        self, ref: str, archived: bool = True, tenant_id: Optional[str] = None
    ) -> Optional[DocumentDetail]:
        doc = self.get_document_ref(ref, tenant_id=tenant_id)
        if not doc:
            return None
        doc.status = "archivado" if archived else "listo"
        doc.archived_at = datetime.now(timezone.utc) if archived else None
        doc.updated_at = datetime.now(timezone.utc)
        return doc

    def delete_document(self, ref: str, tenant_id: Optional[str] = None) -> bool:
        tid = self._tid(tenant_id)
        doc = self.get_document_ref(ref, tenant_id=tid)
        if doc is None:
            return False
        self.documents.pop((tid, doc.slug), None)
        self.documents_by_id.pop(str(doc.id), None)
        self.versions_by_doc.pop(str(doc.id), None)
        self.chunks = [item for item in self.chunks if not (item[0] == tid and item[1].document_slug == doc.slug)]
        return True

    def create_claim(
        self,
        *,
        tenant_id: Optional[str] = None,
        record_type: str = "reclamo",
        order_code: Optional[str] = None,
        claim_type: str,
        description: str,
        conversation_id: Optional[str] = None,
        conversation_summary: str = "",
        customer_contact_masked: str = "",
        priority: str = "media",
    ) -> ClaimRecord:
        tid = self._tid(tenant_id)
        prefix = "ESC" if record_type == "ticket_derivado" else "REC"
        tracking_code = f"{prefix}-{random.randint(1000, 9999)}"
        claim = ClaimRecord(
            id=str(uuid4()),
            tracking_code=tracking_code,
            record_type=record_type,  # type: ignore[arg-type]
            order_code=order_code.upper() if order_code else None,
            conversation_id=conversation_id,
            claim_type=claim_type,
            status="abierto",
            priority=priority,  # type: ignore[arg-type]
            description=mask_pii_text(description),
            conversation_summary=mask_pii_text(conversation_summary),
            customer_contact_masked=mask_pii_text(customer_contact_masked),
            created_at=datetime.now(timezone.utc),
        )
        self.claims.setdefault(tid, []).insert(0, claim)
        return claim

    def record_tool_execution(
        self,
        record: ToolExecutionRecord,
        *,
        tenant_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
    ) -> None:
        self.tool_logs.append(
            {
                "tenant_id": self._tid(tenant_id),
                "conversation_id": conversation_id,
                "tool_name": record.tool_name,
                "arguments_masked": mask_pii_dict(record.arguments_masked),
                "result_summary": mask_pii_text(record.result_summary),
                "requires_confirmation": record.requires_confirmation,
                "confirmed": record.confirmed,
                "status": record.status,
                "latency_ms": record.latency_ms,
            }
        )

    def record_query_trace(
        self,
        question: str,
        chunk_ids: list[int],
        answer: str,
        model: str,
        latency_ms: int,
        *,
        tenant_id: Optional[str] = None,
        intent: str = "policies",
        provider: str = "demo",
        mode: str = "demo",
        top_score: float = 0.0,
        answered: bool = True,
        escalated: bool = False,
        suggested_topic: Optional[str] = None,
        sources_snapshot: Optional[list[dict]] = None,
        tool_executions: Optional[list[dict]] = None,
    ) -> None:
        self.traces.append(
            {
                "tenant_id": self._tid(tenant_id),
                "question": mask_pii_text(question),
                "intent": intent,
                "chunk_ids": chunk_ids,
                "sources_snapshot": sources_snapshot or [],
                "top_score": top_score,
                "tool_executions": tool_executions or [],
                "answer": mask_pii_text(answer[:500]),
                "model": model,
                "provider": provider,
                "mode": mode,
                "latency_ms": latency_ms,
                "answered": answered,
                "escalated": escalated,
                "suggested_topic": suggested_topic,
            }
        )
