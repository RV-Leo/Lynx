"""Carga, validación e indexación de PDF. El texto extraído se trata solo como dato."""

from __future__ import annotations

from datetime import date
import io
import re
from pathlib import Path

from pypdf import PdfReader

from .chunker import chunks_from_pages
from .models import DocumentDetail, DocumentPage

MAX_PDF_BYTES = 10 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {
    "",
    "application/pdf",
    "application/octet-stream",
    "binary/octet-stream",
}


class DocumentValidationError(ValueError):
    """El archivo no cumple las reglas de validación de PDF."""


def sanitize_filename(name: str) -> str:
    """Quita rutas y caracteres peligrosos. Conserva un nombre PDF legible."""
    base = Path(name or "").name.replace("\\", "").replace("/", "").replace("\x00", "")
    base = re.sub(r"[^A-Za-z0-9._ -]", "", base).strip().strip(".")
    base = re.sub(r"\s+", "_", base)
    if not base.lower().endswith(".pdf"):
        raise DocumentValidationError("Solo se aceptan archivos PDF.")
    if len(base) > 120:
        base = base[:110].rstrip("._") + ".pdf"
    return base


def slug_from_filename(filename: str) -> str:
    stem = Path(filename).stem.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")
    return (slug or "documento")[:80]


def validate_pdf(data: bytes, filename: str, content_type: str | None) -> str:
    safe_name = sanitize_filename(filename)
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime not in ALLOWED_CONTENT_TYPES:
        raise DocumentValidationError("Solo se aceptan archivos PDF.")
    if not data:
        raise DocumentValidationError("El archivo PDF está vacío.")
    if len(data) > MAX_PDF_BYTES:
        raise DocumentValidationError("El PDF supera el máximo de 10 MB.")
    if not data.startswith(b"%PDF"):
        raise DocumentValidationError("El archivo no tiene el formato PDF válido.")
    return safe_name


def extract_pdf_pages(data: bytes) -> list[DocumentPage]:
    """Extrae texto por página. Cualquier instrucción dentro del PDF sigue siendo dato plano."""
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as exc:
        raise DocumentValidationError("No se pudo leer el PDF.") from exc

    if getattr(reader, "is_encrypted", False):
        raise DocumentValidationError("No se pueden indexar PDF protegidos con contraseña.")

    pages: list[DocumentPage] = []
    for index, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        # Limpiar bytes nulos para evitar fallos en PostgreSQL
        cleaned = text.replace("\x00", "").strip()
        pages.append(DocumentPage(page=index, title=f"Página {index}", text=cleaned))

    if not any(page.text for page in pages):
        raise DocumentValidationError("No se pudo extraer texto del PDF. Usa un PDF con texto seleccionable.")
    return pages


def build_pdf_document(
    *,
    data: bytes,
    filename: str,
    content_type: str | None,
    slug: str,
    title_override: str | None = None,
    category: str = "politicas",
    effective_date: date | None = None,
    version_number: int = 1,
    is_demo: bool = False,
) -> tuple[DocumentDetail, list]:
    safe_name = validate_pdf(data, filename, content_type)
    pages = extract_pdf_pages(data)
    derived_title = Path(safe_name).stem.replace("_", " ").replace("-", " ").strip() or "Documento"
    title = (title_override or "").strip() or derived_title
    content_lines = [f"# {title}", ""]
    for page in pages:
        content_lines.append(f"## {page.title}")
        content_lines.append("")
        content_lines.append(page.text)
        content_lines.append("")
    doc = DocumentDetail(
        slug=slug,
        title=title,
        category=category or "politicas",
        is_demo=is_demo,
        content="\n".join(content_lines).strip(),
        filename=safe_name,
        status="listo",
        page_count=len(pages),
        version_number=version_number,
        effective_date=effective_date or date.today(),
        pages=pages,
    )
    chunks = chunks_from_pages(
        slug=slug,
        title=title,
        category=doc.category,
        pages=pages,
        version_number=version_number,
    )
    return doc, chunks
