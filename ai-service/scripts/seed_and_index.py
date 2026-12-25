"""Script para aplicar migraciones multi-tenant, sembrar Brava Tech & Hogar e indexar documentos."""

import json
import os
from pathlib import Path
import psycopg
from psycopg.types.json import Jsonb

from app.chunker import parse_markdown_document
from app.config import settings

DEMO_TENANT_ID = "00000000-0000-4000-8000-000000000001"


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _find_project_root(script_file: Path = Path(__file__)) -> Path:
    """Encuentra el directorio raíz tanto en el checkout como en la imagen Docker."""
    resolved = script_file.resolve()
    for candidate in (resolved.parents[2], resolved.parents[1]):
        if (candidate / "db" / "migrations" / "001_multitenant_schema.sql").is_file():
            return candidate
        if (candidate / "db" / "init" / "001_schema.sql").is_file():
            return candidate
    raise FileNotFoundError("No se encontraron migraciones SQL junto al servicio de IA.")


def run_seed_and_index(
    database_url: str | None = None,
    data_dir: str | None = None,
    schema_path: str | None = None,
) -> dict[str, int]:
    db_url = database_url or settings.database_url
    base_data = Path(data_dir or settings.data_dir)
    root_dir = _find_project_root()
    migrations_dir = root_dir / "db" / "migrations"

    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            if schema_path:
                cur.execute(Path(schema_path).read_text(encoding="utf-8"))
            elif migrations_dir.is_dir():
                for mig in sorted(migrations_dir.glob("*.sql")):
                    cur.execute(mig.read_text(encoding="utf-8"))
            else:
                raise FileNotFoundError(f"No se encontró el directorio de migraciones: {migrations_dir}")

            # Cargar negocio demo desde JSON
            tenant_file = base_data / "seeds" / "tenant.json"
            tenant = json.loads(tenant_file.read_text(encoding="utf-8")) if tenant_file.exists() else {}
            tenant_id = tenant.get("id", DEMO_TENANT_ID)

            if tenant:
                cur.execute(
                    """
                    INSERT INTO tenants (
                        id, slug, name, industry, public_key, assistant_name, assistant_tone,
                        welcome_message, primary_color, secondary_color, background_color,
                        allowed_domains, escalation_threshold, is_demo, active
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (slug) DO UPDATE SET
                        name = EXCLUDED.name,
                        industry = EXCLUDED.industry,
                        assistant_name = EXCLUDED.assistant_name,
                        assistant_tone = EXCLUDED.assistant_tone,
                        welcome_message = EXCLUDED.welcome_message,
                        primary_color = EXCLUDED.primary_color,
                        secondary_color = EXCLUDED.secondary_color,
                        background_color = EXCLUDED.background_color,
                        allowed_domains = EXCLUDED.allowed_domains,
                        escalation_threshold = EXCLUDED.escalation_threshold
                    RETURNING id
                    """,
                    (
                        tenant_id,
                        tenant["slug"],
                        tenant["name"],
                        tenant["industry"],
                        tenant["public_key"],
                        tenant["assistant_name"],
                        tenant["assistant_tone"],
                        tenant["welcome_message"],
                        tenant["primary_color"],
                        tenant["secondary_color"],
                        tenant["background_color"],
                        tenant["allowed_domains"],
                        tenant["escalation_threshold"],
                        True,
                        True,
                    ),
                )
                tenant_id = str(cur.fetchone()[0])

            # Indexar documentos base con versión 1 vigente
            docs_dir = base_data / "documents"
            docs_count = 0
            chunks_count = 0
            for md_file in sorted(docs_dir.glob("*.md")):
                doc, chunks = parse_markdown_document(md_file)
                cur.execute(
                    """
                    INSERT INTO documents (
                        tenant_id, slug, title, category, status, is_demo,
                        effective_date, page_count, filename
                    )
                    VALUES (%s, %s, %s, %s, 'listo', %s, CURRENT_DATE, %s, %s)
                    ON CONFLICT (tenant_id, slug) DO UPDATE SET
                        title = EXCLUDED.title,
                        category = EXCLUDED.category,
                        status = 'listo',
                        page_count = EXCLUDED.page_count,
                        filename = EXCLUDED.filename,
                        updated_at = NOW()
                    RETURNING id
                    """,
                    (tenant_id, doc.slug, doc.title, doc.category, True, doc.page_count, doc.filename),
                )
                doc_id = cur.fetchone()[0]

                cur.execute(
                    "UPDATE document_versions SET status = 'archivada' WHERE document_id = %s AND status = 'vigente'",
                    (doc_id,),
                )
                cur.execute(
                    "SELECT COALESCE(MAX(version_number), 0) + 1 FROM document_versions WHERE document_id = %s",
                    (doc_id,),
                )
                next_version = int(cur.fetchone()[0])

                cur.execute(
                    """
                    INSERT INTO document_versions (
                        tenant_id, document_id, version_number, status, title, filename,
                        content_markdown, pages, page_count, effective_date
                    )
                    VALUES (%s, %s, %s, 'vigente', %s, %s, %s, %s, %s, CURRENT_DATE)
                    RETURNING id
                    """,
                    (
                        tenant_id,
                        doc_id,
                        next_version,
                        doc.title,
                        doc.filename,
                        doc.content,
                        Jsonb([p.model_dump() for p in doc.pages]),
                        doc.page_count,
                    ),
                )
                version_id = cur.fetchone()[0]

                cur.execute("UPDATE documents SET current_version_id = %s WHERE id = %s", (version_id, doc_id))
                cur.execute("UPDATE chunks SET is_active = FALSE WHERE document_id = %s", (doc_id,))

                for chunk in chunks:
                    cur.execute(
                        """
                        INSERT INTO chunks (
                            tenant_id, document_id, document_version_id, section_title,
                            chunk_index, page_number, content, token_count, embedding, metadata, is_active
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::vector, %s, TRUE)
                        """,
                        (
                            tenant_id,
                            doc_id,
                            version_id,
                            chunk.section_title,
                            chunk.chunk_index,
                            chunk.page_number,
                            chunk.content,
                            len(chunk.content.split()),
                            _vector_literal(chunk.embedding),
                            Jsonb(chunk.metadata),
                        ),
                    )
                    chunks_count += 1
                docs_count += 1

            # Sembrar 12 pedidos y sus order_items
            orders_file = base_data / "seeds" / "orders.json"
            orders = json.loads(orders_file.read_text(encoding="utf-8"))
            order_id_by_code: dict[str, str] = {}
            for order in orders:
                cur.execute(
                    """
                    INSERT INTO orders (
                        tenant_id, code, customer_alias, customer_email_masked, customer_phone_masked,
                        status, district, address_masked, total_pen, estimated_delivery, tracking_note, timeline
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (tenant_id, code) DO UPDATE SET
                        customer_alias = EXCLUDED.customer_alias,
                        customer_email_masked = EXCLUDED.customer_email_masked,
                        customer_phone_masked = EXCLUDED.customer_phone_masked,
                        status = EXCLUDED.status,
                        district = EXCLUDED.district,
                        address_masked = EXCLUDED.address_masked,
                        total_pen = EXCLUDED.total_pen,
                        estimated_delivery = EXCLUDED.estimated_delivery,
                        tracking_note = EXCLUDED.tracking_note,
                        timeline = EXCLUDED.timeline,
                        last_update = NOW()
                    RETURNING id
                    """,
                    (
                        tenant_id,
                        order["code"],
                        order["customer_alias"],
                        order.get("customer_email_masked", ""),
                        order.get("customer_phone_masked", ""),
                        order["status"],
                        order["district"],
                        order.get("address_masked", ""),
                        order["total_pen"],
                        order["estimated_delivery"],
                        order["tracking_note"],
                        Jsonb(order.get("timeline", [])),
                    ),
                )
                order_id = str(cur.fetchone()[0])
                order_id_by_code[order["code"]] = order_id

                cur.execute("DELETE FROM order_items WHERE order_id = %s", (order_id,))
                for item in order.get("items", []):
                    qty = int(item["qty"])
                    price = float(item["price_pen"])
                    cur.execute(
                        """
                        INSERT INTO order_items (
                            tenant_id, order_id, sku, name, category, qty, unit_price_pen, subtotal_pen
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            tenant_id,
                            order_id,
                            item["sku"],
                            item["name"],
                            item.get("category", "general"),
                            qty,
                            price,
                            round(qty * price, 2),
                        ),
                    )

            # Sembrar 6 incidencias
            metrics_file = base_data / "seeds" / "logistics_metrics.json"
            metrics_payload = json.loads(metrics_file.read_text(encoding="utf-8"))
            cur.execute("DELETE FROM incidents WHERE tenant_id = %s", (tenant_id,))
            incidents = metrics_payload.get("incidents", [])
            for inc in incidents:
                ord_code = inc.get("order_code")
                cur.execute(
                    """
                    INSERT INTO incidents (
                        tenant_id, order_id, order_code, category, severity, status,
                        summary, suggested_action, reported_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, COALESCE(%s::timestamptz, NOW()))
                    """,
                    (
                        tenant_id,
                        order_id_by_code.get(ord_code) if ord_code else None,
                        ord_code,
                        inc["category"],
                        inc["severity"],
                        inc["status"],
                        inc["summary"],
                        inc.get("suggested_action", ""),
                        inc.get("reported_at"),
                    ),
                )

            # Sembrar reclamos y tickets derivados de demo
            claims_file = base_data / "seeds" / "claims.json"
            claims = json.loads(claims_file.read_text(encoding="utf-8")) if claims_file.exists() else []
            for cl in claims:
                ord_code = cl.get("order_code")
                cur.execute(
                    """
                    INSERT INTO claims (
                        tenant_id, tracking_code, record_type, order_id, order_code,
                        claim_type, status, priority, description, conversation_summary,
                        customer_contact_masked, created_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, COALESCE(%s::timestamptz, NOW()))
                    ON CONFLICT (tenant_id, tracking_code) DO NOTHING
                    """,
                    (
                        tenant_id,
                        cl["tracking_code"],
                        cl.get("record_type", "reclamo"),
                        order_id_by_code.get(ord_code) if ord_code else None,
                        ord_code,
                        cl["claim_type"],
                        cl["status"],
                        cl.get("priority", "media"),
                        cl["description"],
                        cl.get("conversation_summary", ""),
                        cl.get("customer_contact_masked", ""),
                        cl.get("created_at"),
                    ),
                )

        conn.commit()

    return {
        "documents": docs_count,
        "chunks": chunks_count,
        "orders": len(orders),
        "incidents": len(incidents),
        "claims": len(claims),
    }


if __name__ == "__main__":
    summary = run_seed_and_index(
        database_url=os.getenv("DATABASE_URL"),
        data_dir=os.getenv("DATA_DIR"),
    )
    print(f"Lynx seed & index completado: {summary}")
