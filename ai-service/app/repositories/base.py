from typing import Optional, Protocol

from ..embeddings import keyword_overlap_score
from ..models import (
    DocumentDetail,
    DocumentSummary,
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
