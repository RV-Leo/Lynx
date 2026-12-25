from datetime import date
import random
from typing import Optional
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from ..config import settings
from ..embeddings import embed_text_configurable
from ..models import (
    ChunkRecord,
    ClaimRecord,
    DocumentDetail,
    DocumentPage,
    DocumentSummary,
    DocumentVersionSummary,
    LogisticsIncidentRecord,
    LogisticsMetricRecord,
    LogisticsSummary,
    OrderItem,
    OrderRecord,
    OrderTimelineStep,
    SourceCitation,
    TenantSettings,
    ToolExecutionRecord,
)
from ..privacy import mask_pii_dict, mask_pii_text
from .base import DatabaseUnavailableError, _format_vector_literal, _hybrid_score


class PostgresRepository:
    """Repositorio multi-tenant conectado a PostgreSQL / Supabase + pgvector."""

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def _tid(self, tenant_id: Optional[str]) -> str:
        return tenant_id or settings.default_tenant_id

    def _connect(self) -> psycopg.Connection:
        try:
            return psycopg.connect(self.database_url, connect_timeout=4, row_factory=dict_row)
        except Exception as exc:
            raise DatabaseUnavailableError(f"No se pudo conectar a PostgreSQL: {exc}") from exc

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        try:
            with self._connect() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) AS total FROM chunks WHERE is_active = TRUE")
                    row = cur.fetchone()
                    count = int(row["total"]) if row else 0
            return True, count, None
        except DatabaseUnavailableError as exc:
            return False, 0, str(exc)
        except Exception as exc:
            return False, 0, str(exc)

    def get_tenant_settings(self, tenant_id: Optional[str] = None) -> Optional[TenantSettings]:
        tid = self._tid(tenant_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id::text, slug, name, industry, public_key, assistant_name,
                           assistant_tone, welcome_message, primary_color, secondary_color,
                           background_color, allowed_domains, escalation_threshold, is_demo
                    FROM tenants
                    WHERE id = %s::uuid
                    """,
                    (tid,),
                )
                row = cur.fetchone()
        if not row:
            return None
        row["escalation_threshold"] = float(row["escalation_threshold"])
        return TenantSettings(**row)

    def search_chunks(
        self, query: str, top_k: int = 5, tenant_id: Optional[str] = None
    ) -> list[SourceCitation]:
        tid = self._tid(tenant_id)
        vec, _ = embed_text_configurable(
            query,
            provider=settings.embedding_provider,
            model=settings.embedding_model,
            api_key=settings.embedding_api_key,
        )
        query_vec = _format_vector_literal(vec)
        sql = """
            SELECT
                c.id AS chunk_id,
                d.slug AS document_slug,
                d.title AS document_title,
                c.section_title,
                c.content,
                c.page_number,
                dv.version_number,
                1 - (c.embedding <=> %s::vector) AS vector_sim
            FROM chunks c
            JOIN documents d ON d.id = c.document_id
            JOIN document_versions dv ON dv.id = c.document_version_id
            WHERE c.tenant_id = %s::uuid
              AND c.is_active = TRUE
              AND d.status = 'listo'
              AND dv.status = 'vigente'
            ORDER BY c.embedding <=> %s::vector ASC
            LIMIT %s
        """
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (query_vec, tid, query_vec, max(top_k * 3, 15)))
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
                    version_number=int(row["version_number"] or 1),
                )
            )
        scored.sort(key=lambda item: item.score, reverse=True)
        return scored[:top_k]

    def get_order(self, code: str, tenant_id: Optional[str] = None) -> Optional[OrderRecord]:
        tid = self._tid(tenant_id)
        normalized_code = code.strip().upper()
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id::text, tenant_id::text, code, customer_alias,
                           customer_email_masked, customer_phone_masked,
                           status, district, address_masked, total_pen,
                           estimated_delivery, last_update, tracking_note, timeline
                    FROM orders
                    WHERE tenant_id = %s::uuid AND code = %s
                    """,
                    (tid, normalized_code),
                )
                row = cur.fetchone()
                if not row:
                    return None
                cur.execute(
                    """
                    SELECT sku, name, category, qty, unit_price_pen AS price_pen
                    FROM order_items
                    WHERE tenant_id = %s::uuid AND order_id = %s::uuid
                    ORDER BY created_at ASC
                    """,
                    (tid, row["id"]),
                )
                items = [
                    OrderItem(
                        sku=i["sku"],
                        name=i["name"],
                        category=i["category"],
                        qty=int(i["qty"]),
                        price_pen=float(i["price_pen"]),
                    )
                    for i in cur.fetchall()
                ]
        return OrderRecord(
            id=row["id"],
            tenant_id=row["tenant_id"],
            code=row["code"],
            customer_alias=row["customer_alias"],
            customer_email_masked=row["customer_email_masked"],
            customer_phone_masked=row["customer_phone_masked"],
            status=row["status"],
            district=row["district"],
            address_masked=row["address_masked"],
            items=items,
            total_pen=float(row["total_pen"]),
            estimated_delivery=row["estimated_delivery"],
            last_update=row["last_update"],
            tracking_note=row["tracking_note"],
            timeline=[OrderTimelineStep(**s) for s in (row["timeline"] or [])],
        )

    def list_orders(self, tenant_id: Optional[str] = None) -> list[OrderRecord]:
        tid = self._tid(tenant_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT code FROM orders WHERE tenant_id = %s::uuid ORDER BY created_at DESC
                    """,
                    (tid,),
                )
                codes = [r["code"] for r in cur.fetchall()]
        results: list[OrderRecord] = []
        for code in codes:
            rec = self.get_order(code, tenant_id=tid)
            if rec:
                results.append(rec)
        return results

    def get_logistics_summary(self, tenant_id: Optional[str] = None) -> LogisticsSummary:
        tid = self._tid(tenant_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT status, COUNT(*)::int AS total
                    FROM orders
                    WHERE tenant_id = %s::uuid
                    GROUP BY status
                    """,
                    (tid,),
                )
                counts = {r["status"]: int(r["total"]) for r in cur.fetchall()}

                cur.execute(
                    """
                    SELECT id::text, order_code, category, severity, status, summary,
                           suggested_action, reported_at, resolved_at
                    FROM incidents
                    WHERE tenant_id = %s::uuid
                    ORDER BY reported_at DESC
                    LIMIT 20
                    """,
                    (tid,),
                )
                incident_rows = cur.fetchall()

        pending = counts.get("recibido", 0) + counts.get("en_preparacion", 0) + counts.get("listo_para_retiro", 0)
        in_transit = counts.get("despachado", 0) + counts.get("en_ruta", 0)
        delayed = counts.get("retrasado", 0) + counts.get("incidencia_reportada", 0)
        delivered = counts.get("entregado", 0)
        total_active = max(1, sum(v for k, v in counts.items() if k != "cancelado"))
        open_inc = sum(1 for r in incident_rows if r["status"] in ("abierta", "en_revision"))
        on_time = round(((total_active - delayed) / total_active) * 100.0, 1)

        latest = LogisticsMetricRecord(
            metric_date=date.today(),
            pending_orders=pending,
            in_transit_orders=in_transit,
            delayed_orders=delayed,
            delivered_today=delivered,
            open_incidents=open_inc,
            on_time_rate=on_time,
            notes="Indicadores calculados dinámicamente desde pedidos e incidencias del negocio.",
        )
        incidents = [LogisticsIncidentRecord(**r) for r in incident_rows]
        return LogisticsSummary(latest_metric=latest, recent_incidents=incidents)

    def list_documents(
        self, tenant_id: Optional[str] = None, include_archived: bool = True
    ) -> list[DocumentSummary]:
        tid = self._tid(tenant_id)
        where_archived = "" if include_archived else "AND d.status <> 'archivado'"
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT d.id::text, d.tenant_id::text, d.slug, d.title, d.category,
                           d.is_demo, d.status, d.page_count, d.filename,
                           COALESCE(dv.version_number, 1) AS version_number,
                           d.effective_date, d.storage_path, d.updated_at, d.archived_at,
                           d.error_message
                    FROM documents d
                    LEFT JOIN document_versions dv ON dv.id = d.current_version_id
                    WHERE d.tenant_id = %s::uuid {where_archived}
                    ORDER BY d.updated_at DESC, d.slug ASC
                    """,
                    (tid,),
                )
                rows = cur.fetchall()
        result: list[DocumentSummary] = []
        for r in rows:
            sp = r.pop("storage_path", None) or ""
            r["storage_backend"] = "supabase" if sp.startswith("supabase://") else "local"
            result.append(DocumentSummary(**r))
        return result

    def get_document(self, slug: str, tenant_id: Optional[str] = None) -> Optional[DocumentDetail]:
        return self.get_document_ref(slug, tenant_id=tenant_id)

    def get_document_ref(self, ref: str, tenant_id: Optional[str] = None) -> Optional[DocumentDetail]:
        tid = self._tid(tenant_id)
        is_uuid = len(str(ref)) == 36 and str(ref).count("-") == 4
        condition = "d.id = %s::uuid" if is_uuid else "d.slug = %s"
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    f"""
                    SELECT d.id::text, d.tenant_id::text, d.slug, d.title, d.category,
                           d.is_demo, d.status, d.page_count, d.filename,
                           COALESCE(dv.version_number, 1) AS version_number,
                           d.effective_date, d.storage_path, d.updated_at, d.archived_at,
                           d.error_message,
                           COALESCE(dv.content_markdown, '') AS content,
                           COALESCE(dv.pages, '[]'::jsonb) AS pages
                    FROM documents d
                    LEFT JOIN document_versions dv ON dv.id = d.current_version_id
                    WHERE d.tenant_id = %s::uuid AND {condition}
                    """,
                    (tid, ref),
                )
                row = cur.fetchone()
                if not row:
                    return None
                cur.execute(
                    """
                    SELECT id::text, version_number, status, title, filename, page_count,
                           effective_date, storage_path, created_at
                    FROM document_versions
                    WHERE tenant_id = %s::uuid AND document_id = %s::uuid
                    ORDER BY version_number DESC
                    """,
                    (tid, row["id"]),
                )
                versions = [DocumentVersionSummary(**v) for v in cur.fetchall()]
        sp = row.pop("storage_path", None) or ""
        row["storage_backend"] = "supabase" if sp.startswith("supabase://") else "local"
        row["pages"] = [DocumentPage(**p) for p in (row["pages"] or [])]
        row["versions"] = versions
        return DocumentDetail(**row)

    def get_document_versions(
        self, ref: str, tenant_id: Optional[str] = None
    ) -> list[DocumentVersionSummary]:
        doc = self.get_document_ref(ref, tenant_id=tenant_id)
        return doc.versions if doc else []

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
        pages_payload = [page.model_dump() for page in doc.pages]
        with self._connect() as conn:
            with conn.cursor() as cur:
                if replace_id:
                    cur.execute(
                        """
                        UPDATE documents SET
                            title = %s, category = %s, status = 'listo',
                            effective_date = %s, page_count = %s, filename = %s,
                            storage_path = %s, error_message = NULL, archived_at = NULL,
                            updated_at = NOW()
                        WHERE tenant_id = %s::uuid AND id = %s::uuid
                        RETURNING id::text, slug
                        """,
                        (
                            doc.title,
                            doc.category,
                            doc.effective_date,
                            doc.page_count,
                            doc.filename,
                            storage_path,
                            tid,
                            replace_id,
                        ),
                    )
                    updated = cur.fetchone()
                    if not updated:
                        raise KeyError(replace_id)
                    doc_id = updated["id"]
                    doc.slug = updated["slug"]
                else:
                    cur.execute(
                        """
                        INSERT INTO documents (
                            tenant_id, slug, title, category, status, is_demo,
                            effective_date, page_count, filename, storage_path
                        )
                        VALUES (%s::uuid, %s, %s, %s, 'listo', %s, %s, %s, %s, %s)
                        ON CONFLICT (tenant_id, slug) DO UPDATE SET
                            title = EXCLUDED.title,
                            category = EXCLUDED.category,
                            status = 'listo',
                            effective_date = EXCLUDED.effective_date,
                            page_count = EXCLUDED.page_count,
                            filename = EXCLUDED.filename,
                            storage_path = EXCLUDED.storage_path,
                            error_message = NULL,
                            archived_at = NULL,
                            updated_at = NOW()
                        RETURNING id::text
                        """,
                        (
                            tid,
                            doc.slug,
                            doc.title,
                            doc.category,
                            doc.is_demo,
                            doc.effective_date,
                            doc.page_count,
                            doc.filename,
                            storage_path,
                        ),
                    )
                    doc_id = cur.fetchone()["id"]

                # Archivar versiones previas y desactivar sus chunks
                cur.execute(
                    "UPDATE document_versions SET status = 'archivada' WHERE tenant_id = %s::uuid AND document_id = %s::uuid AND status = 'vigente'",
                    (tid, doc_id),
                )
                cur.execute(
                    "SELECT COALESCE(MAX(version_number), 0) + 1 AS next_v FROM document_versions WHERE document_id = %s::uuid",
                    (doc_id,),
                )
                next_v = int(cur.fetchone()["next_v"])

                cur.execute(
                    """
                    INSERT INTO document_versions (
                        tenant_id, document_id, version_number, status, title, filename,
                        storage_path, content_markdown, pages, page_count, effective_date
                    )
                    VALUES (%s::uuid, %s::uuid, %s, 'vigente', %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id::text
                    """,
                    (
                        tid,
                        doc_id,
                        next_v,
                        doc.title,
                        doc.filename,
                        storage_path,
                        doc.content,
                        Jsonb(pages_payload),
                        doc.page_count,
                        doc.effective_date,
                    ),
                )
                version_id = cur.fetchone()["id"]

                cur.execute(
                    "UPDATE documents SET current_version_id = %s::uuid WHERE id = %s::uuid",
                    (version_id, doc_id),
                )
                cur.execute(
                    "UPDATE chunks SET is_active = FALSE WHERE tenant_id = %s::uuid AND document_id = %s::uuid",
                    (tid, doc_id),
                )

                for chunk in chunks:
                    cur.execute(
                        """
                        INSERT INTO chunks (
                            tenant_id, document_id, document_version_id, section_title,
                            chunk_index, page_number, content, token_count, embedding, metadata, is_active
                        )
                        VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s::vector, %s, TRUE)
                        """,
                        (
                            tid,
                            doc_id,
                            version_id,
                            chunk.section_title,
                            chunk.chunk_index,
                            chunk.page_number,
                            chunk.content,
                            chunk.token_count or len(chunk.content.split()),
                            _format_vector_literal(chunk.embedding),
                            Jsonb(chunk.metadata),
                        ),
                    )
            conn.commit()
        return self.get_document_ref(doc_id, tenant_id=tid) or doc

    def archive_document(
        self, ref: str, archived: bool = True, tenant_id: Optional[str] = None
    ) -> Optional[DocumentDetail]:
        tid = self._tid(tenant_id)
        doc = self.get_document_ref(ref, tenant_id=tid)
        if not doc:
            return None
        new_status = "archivado" if archived else "listo"
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE documents SET
                        status = %s,
                        archived_at = CASE WHEN %s THEN NOW() ELSE NULL END,
                        updated_at = NOW()
                    WHERE tenant_id = %s::uuid AND id = %s::uuid
                    """,
                    (new_status, archived, tid, doc.id),
                )
            conn.commit()
        return self.get_document_ref(str(doc.id), tenant_id=tid)

    def delete_document(self, ref: str, tenant_id: Optional[str] = None) -> bool:
        tid = self._tid(tenant_id)
        doc = self.get_document_ref(ref, tenant_id=tid)
        if not doc:
            return False
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM documents WHERE tenant_id = %s::uuid AND id = %s::uuid RETURNING id",
                    (tid, doc.id),
                )
                deleted = cur.fetchone()
            conn.commit()
        return deleted is not None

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
        with self._connect() as conn:
            with conn.cursor() as cur:
                order_id = None
                if order_code:
                    cur.execute(
                        "SELECT id::text FROM orders WHERE tenant_id = %s::uuid AND code = %s",
                        (tid, order_code.upper()),
                    )
                    ord_row = cur.fetchone()
                    if ord_row:
                        order_id = ord_row["id"]
                cur.execute(
                    """
                    INSERT INTO claims (
                        tenant_id, tracking_code, record_type, order_id, order_code,
                        conversation_id, claim_type, status, priority, description,
                        conversation_summary, customer_contact_masked
                    )
                    VALUES (%s::uuid, %s, %s, %s::uuid, %s, %s::uuid, %s, 'abierto', %s, %s, %s, %s)
                    RETURNING id::text, created_at
                    """,
                    (
                        tid,
                        tracking_code,
                        record_type,
                        order_id,
                        order_code.upper() if order_code else None,
                        conversation_id,
                        claim_type,
                        priority,
                        mask_pii_text(description),
                        mask_pii_text(conversation_summary),
                        mask_pii_text(customer_contact_masked),
                    ),
                )
                row = cur.fetchone()
            conn.commit()
        return ClaimRecord(
            id=row["id"],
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
            created_at=row["created_at"],
        )

    def record_tool_execution(
        self,
        record: ToolExecutionRecord,
        *,
        tenant_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
    ) -> None:
        tid = self._tid(tenant_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO tool_execution_logs (
                        tenant_id, conversation_id, tool_name, arguments_masked,
                        result_summary, requires_confirmation, confirmed, status, latency_ms
                    )
                    VALUES (%s::uuid, %s::uuid, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        tid,
                        conversation_id,
                        record.tool_name,
                        Jsonb(mask_pii_dict(record.arguments_masked)),
                        mask_pii_text(record.result_summary),
                        record.requires_confirmation,
                        record.confirmed,
                        record.status,
                        record.latency_ms,
                    ),
                )
            conn.commit()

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
        tid = self._tid(tenant_id)
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO query_logs (
                        tenant_id, question, intent, chunk_ids, sources_snapshot,
                        top_score, tool_executions, answer_preview, model, provider,
                        mode, latency_ms, answered, escalated, suggested_topic
                    )
                    VALUES (%s::uuid, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        tid,
                        mask_pii_text(question),
                        intent,
                        Jsonb(chunk_ids),
                        Jsonb(sources_snapshot or []),
                        top_score,
                        Jsonb(tool_executions or []),
                        mask_pii_text(answer[:500]),
                        model,
                        provider,
                        mode,
                        latency_ms,
                        answered,
                        escalated,
                        suggested_topic,
                    ),
                )
            conn.commit()
