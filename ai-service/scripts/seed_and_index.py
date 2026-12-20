"""Script para inicializar esquema SQL, indexar documentos de demostración y sembrar datos ficticios."""

import json
import os
from pathlib import Path
import psycopg
from psycopg.types.json import Jsonb

from app.chunker import parse_markdown_document
from app.config import settings


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _find_project_root(script_file: Path = Path(__file__)) -> Path:
    """Encuentra el directorio raíz tanto en el checkout como en la imagen Docker."""
    resolved = script_file.resolve()
    for candidate in (resolved.parents[2], resolved.parents[1]):
        if (candidate / "db" / "init" / "001_schema.sql").is_file():
            return candidate
    raise FileNotFoundError("No se encontró db/init/001_schema.sql junto al servicio de IA.")


def run_seed_and_index(
    database_url: str | None = None,
    data_dir: str | None = None,
    schema_path: str | None = None,
) -> dict[str, int]:
    db_url = database_url or settings.database_url
    base_data = Path(data_dir or settings.data_dir)
    root_dir = _find_project_root()
    schema_file = Path(schema_path) if schema_path else root_dir / "db" / "init" / "001_schema.sql"
    migration_file = root_dir / "db" / "init" / "002_documents_rag.sql"

    if not schema_file.is_file():
        raise FileNotFoundError(f"No se encontró el esquema de base de datos: {schema_file}")
    if not migration_file.is_file():
        raise FileNotFoundError(f"No se encontró la migración RAG requerida: {migration_file}")

    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            if schema_file.exists():
                cur.execute(schema_file.read_text(encoding="utf-8"))
            cur.execute(migration_file.read_text(encoding="utf-8"))

            docs_dir = base_data / "documents"
            docs_count = 0
            chunks_count = 0
            for md_file in sorted(docs_dir.glob("*.md")):
                doc, chunks = parse_markdown_document(md_file)
                cur.execute(
                    """
                    INSERT INTO documents (slug, title, category, is_demo, content, status, page_count, filename, pages)
                    VALUES (%s, %s, %s, %s, %s, 'listo', %s, %s, %s)
                    ON CONFLICT (slug) DO UPDATE SET
                        title = EXCLUDED.title,
                        category = EXCLUDED.category,
                        is_demo = EXCLUDED.is_demo,
                        content = EXCLUDED.content,
                        status = 'listo', page_count = EXCLUDED.page_count,
                        filename = EXCLUDED.filename, pages = EXCLUDED.pages,
                        updated_at = NOW()
                    RETURNING id
                    """,
                    (doc.slug, doc.title, doc.category, doc.is_demo, doc.content, doc.page_count,
                     doc.filename, Jsonb([page.model_dump() for page in doc.pages])),
                )
                doc_id = cur.fetchone()[0]
                cur.execute("DELETE FROM document_chunks WHERE document_id = %s", (doc_id,))

                for chunk in chunks:
                    cur.execute(
                        """
                        INSERT INTO document_chunks
                            (document_id, section_title, chunk_index, content, embedding, metadata, page_number)
                        VALUES (%s, %s, %s, %s, %s::vector, %s, %s)
                        """,
                        (
                            doc_id,
                            chunk.section_title,
                            chunk.chunk_index,
                            chunk.content,
                            _vector_literal(chunk.embedding),
                            Jsonb(chunk.metadata),
                            chunk.page_number,
                        ),
                    )
                    chunks_count += 1
                docs_count += 1

            orders_file = base_data / "seeds" / "orders.json"
            orders = json.loads(orders_file.read_text(encoding="utf-8"))
            for order in orders:
                cur.execute(
                    """
                    INSERT INTO orders
                        (code, customer_alias, status, district, items, total_pen, estimated_delivery, tracking_note)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (code) DO UPDATE SET
                        customer_alias = EXCLUDED.customer_alias,
                        status = EXCLUDED.status,
                        district = EXCLUDED.district,
                        items = EXCLUDED.items,
                        total_pen = EXCLUDED.total_pen,
                        estimated_delivery = EXCLUDED.estimated_delivery,
                        tracking_note = EXCLUDED.tracking_note,
                        last_update = NOW()
                    """,
                    (
                        order["code"],
                        order["customer_alias"],
                        order["status"],
                        order["district"],
                        Jsonb(order["items"]),
                        order["total_pen"],
                        order["estimated_delivery"],
                        order["tracking_note"],
                    ),
                )

            metrics_file = base_data / "seeds" / "logistics_metrics.json"
            metrics_payload = json.loads(metrics_file.read_text(encoding="utf-8"))
            for metric in metrics_payload.get("daily_metrics", []):
                cur.execute(
                    """
                    INSERT INTO logistics_metrics
                        (metric_date, pending_orders, in_transit_orders, delayed_orders,
                         delivered_today, open_incidents, on_time_rate, notes)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (metric_date) DO UPDATE SET
                        pending_orders = EXCLUDED.pending_orders,
                        in_transit_orders = EXCLUDED.in_transit_orders,
                        delayed_orders = EXCLUDED.delayed_orders,
                        delivered_today = EXCLUDED.delivered_today,
                        open_incidents = EXCLUDED.open_incidents,
                        on_time_rate = EXCLUDED.on_time_rate,
                        notes = EXCLUDED.notes
                    """,
                    (
                        metric["metric_date"],
                        metric["pending_orders"],
                        metric["in_transit_orders"],
                        metric["delayed_orders"],
                        metric["delivered_today"],
                        metric["open_incidents"],
                        metric["on_time_rate"],
                        metric["notes"],
                    ),
                )

            cur.execute("DELETE FROM logistics_incidents")
            for inc in metrics_payload.get("incidents", []):
                cur.execute(
                    """
                    INSERT INTO logistics_incidents (order_code, category, severity, status, summary)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (
                        inc["order_code"],
                        inc["category"],
                        inc["severity"],
                        inc["status"],
                        inc["summary"],
                    ),
                )

        conn.commit()

    return {
        "documents": docs_count,
        "chunks": chunks_count,
        "orders": len(orders),
        "metrics": len(metrics_payload.get("daily_metrics", [])),
    }


if __name__ == "__main__":
    summary = run_seed_and_index(
        database_url=os.getenv("DATABASE_URL"),
        data_dir=os.getenv("DATA_DIR"),
    )
    print(f"Lynx seed & index completado: {summary}")
