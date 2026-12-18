from pathlib import Path
import re
from .embeddings import embed_text
from .models import ChunkRecord, DocumentDetail


CATEGORY_BY_SLUG = {
    "01_cambios_devoluciones_garantias": "cambios_y_garantias",
    "02_preguntas_frecuentes_entregas": "entregas",
    "03_reporte_producto_danado": "producto_danado",
    "04_procedimiento_recepcion_despacho": "operaciones",
}


def parse_markdown_document(path: Path) -> tuple[DocumentDetail, list[ChunkRecord]]:
    """Lee un documento Markdown y lo divide por secciones H2 (##) en fragmentos indexables."""
    raw = path.read_text(encoding="utf-8").strip()
    slug = path.stem
    lines = raw.splitlines()

    title = slug.replace("_", " ").title()
    for line in lines:
        if line.startswith("# "):
            title = line[2:].strip()
            break

    category = CATEGORY_BY_SLUG.get(slug, "general")
    doc = DocumentDetail(
        slug=slug,
        title=title,
        category=category,
        is_demo=True,
        content=raw,
    )

    sections: list[tuple[str, str]] = []
    current_section = "Introducción"
    current_lines: list[str] = []

    for line in lines:
        if line.startswith("## "):
            if current_lines:
                body = "\n".join(current_lines).strip()
                if body and not body.startswith("> **Aviso de demostración:**"):
                    sections.append((current_section, body))
            current_section = re.sub(r"^\d+\.\s*", "", line[3:].strip())
            current_lines = []
        elif not line.startswith("# "):
            current_lines.append(line)

    if current_lines:
        body = "\n".join(current_lines).strip()
        if body:
            sections.append((current_section, body))

    chunks: list[ChunkRecord] = []
    for idx, (section_title, body) in enumerate(sections):
        searchable_text = f"{title}\n{section_title}\n{body}"
        chunks.append(
            ChunkRecord(
                document_slug=slug,
                document_title=title,
                section_title=section_title,
                chunk_index=idx,
                content=body,
                embedding=embed_text(searchable_text),
                metadata={"category": category, "is_demo": True},
            )
        )

    return doc, chunks
