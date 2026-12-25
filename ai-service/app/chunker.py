from datetime import date
from pathlib import Path
import re

from .config import settings
from .embeddings import embed_text_configurable
from .models import ChunkRecord, DocumentDetail, DocumentPage

CATEGORY_BY_SLUG = {
    "01_cambios_devoluciones_garantias": "cambios_y_garantias",
    "02_preguntas_frecuentes_entregas": "entregas",
    "03_reporte_producto_danado": "producto_danado",
    "04_procedimiento_recepcion_despacho": "operaciones",
}

# Ventana objetivo dentro del rango pedido (500–800) con solapamiento de 90 tokens.
TOKEN_TARGET = 650
TOKEN_MAX = 800
TOKEN_OVERLAP = 90


def estimate_tokens(text: str) -> list[str]:
    """Aproxima tokens con palabras separadas por espacio. Funciona sin tokenizador externo."""
    return re.findall(r"\S+", text.strip())


def chunk_token_windows(
    text: str,
    target: int = TOKEN_TARGET,
    overlap: int = TOKEN_OVERLAP,
    maximum: int = TOKEN_MAX,
) -> list[str]:
    """Parte un texto en ventanas de `target` tokens (tope `maximum`) con solapamiento."""
    tokens = estimate_tokens(text)
    if not tokens:
        return []
    if len(tokens) <= maximum:
        return [text.strip()]

    windows: list[str] = []
    start = 0
    while start < len(tokens):
        end = min(start + target, len(tokens))
        if end - start > maximum:
            end = start + maximum
        windows.append(" ".join(tokens[start:end]))
        if end >= len(tokens):
            break
        next_start = end - overlap
        if next_start <= start:
            next_start = end
        start = next_start
    return windows


def chunks_from_pages(
    *,
    slug: str,
    title: str,
    category: str,
    pages: list[DocumentPage],
    version_number: int = 1,
) -> list[ChunkRecord]:
    """Indexa cada página y, si es larga, la divide con la ventana de tokens (500-800)."""
    chunks: list[ChunkRecord] = []
    chunk_index = 0
    for page in pages:
        body = page.text.strip()
        if not body:
            continue
        windows = chunk_token_windows(body)
        total = len(windows)
        for part_idx, window in enumerate(windows):
            section = page.title or f"Página {page.page}"
            if total > 1:
                section = f"{section} ({part_idx + 1}/{total})"
            searchable = f"{title}\n{section}\n{window}"
            vec, emb_model = embed_text_configurable(
                searchable,
                provider=settings.embedding_provider,
                model=settings.embedding_model,
                api_key=settings.embedding_api_key,
            )
            chunks.append(
                ChunkRecord(
                    document_slug=slug,
                    document_title=title,
                    section_title=section,
                    chunk_index=chunk_index,
                    page_number=page.page,
                    content=window,
                    token_count=len(estimate_tokens(window)),
                    embedding=vec,
                    version_number=version_number,
                    metadata={
                        "category": category,
                        "page": page.page,
                        "version": version_number,
                        "embedding_model": emb_model,
                    },
                )
            )
            chunk_index += 1
    return chunks


def parse_markdown_document(path: Path) -> tuple[DocumentDetail, list[ChunkRecord]]:
    """Lee un Markdown de demostración. Cada sección H2 es una página del mismo pipeline."""
    raw = path.read_text(encoding="utf-8").strip()
    slug = path.stem
    lines = raw.splitlines()

    title = slug.replace("_", " ").title()
    for line in lines:
        if line.startswith("# "):
            title = line[2:].strip()
            break

    category = CATEGORY_BY_SLUG.get(slug, "general")
    sections: list[tuple[str, list[str]]] = []
    current_section = "Introducción"
    current_lines: list[str] = []

    def flush() -> None:
        body = "\n".join(current_lines).strip()
        if body and not body.startswith("> **Aviso de demostración:**"):
            sections.append((current_section, current_lines[:]))

    for line in lines:
        if line.startswith("## "):
            flush()
            current_section = re.sub(r"^\d+\.\s*", "", line[3:].strip())
            current_lines = []
        elif not line.startswith("# "):
            current_lines.append(line)
    flush()

    pages: list[DocumentPage] = []
    for idx, (section_title, section_lines) in enumerate(sections, start=1):
        pages.append(
            DocumentPage(
                page=idx,
                title=section_title,
                text="\n".join(section_lines).strip(),
            )
        )

    doc = DocumentDetail(
        slug=slug,
        title=title,
        category=category,
        is_demo=True,
        content=raw,
        filename=path.name,
        status="listo",
        page_count=max(1, len(pages)),
        version_number=1,
        effective_date=date.today(),
        storage_backend="local",
        pages=pages,
    )
    return doc, chunks_from_pages(slug=slug, title=title, category=category, pages=pages, version_number=1)
