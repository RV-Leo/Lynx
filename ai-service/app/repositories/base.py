from typing import Optional, Protocol

from ..embeddings import keyword_overlap_score
from ..models import (
    ClaimRecord,
    DocumentDetail,
    DocumentSummary,
    DocumentVersionSummary,
    LogisticsSummary,
    OrderRecord,
    SourceCitation,
    TenantSettings,
    ToolExecutionRecord,
)


class DatabaseUnavailableError(RuntimeError):
    """Error lanzado cuando PostgreSQL no está accesible."""


class DataRepository(Protocol):
    """Interfaz común multi-tenant para documentos, pedidos, reclamos y trazabilidad."""

    def check_health(self) -> tuple[bool, int, Optional[str]]:
        ...

    def get_tenant_settings(self, tenant_id: Optional[str] = None) -> Optional[TenantSettings]:
        ...

    def search_chunks(
        self, query: str, top_k: int = 5, tenant_id: Optional[str] = None
    ) -> list[SourceCitation]:
        ...

    def get_order(self, code: str, tenant_id: Optional[str] = None) -> Optional[OrderRecord]:
        ...

    def list_orders(self, tenant_id: Optional[str] = None) -> list[OrderRecord]:
        ...

    def get_logistics_summary(self, tenant_id: Optional[str] = None) -> LogisticsSummary:
        ...

    def list_documents(
        self, tenant_id: Optional[str] = None, include_archived: bool = True
    ) -> list[DocumentSummary]:
        ...

    def get_document(self, slug: str, tenant_id: Optional[str] = None) -> Optional[DocumentDetail]:
        ...

    def get_document_versions(
        self, ref: str, tenant_id: Optional[str] = None
    ) -> list[DocumentVersionSummary]:
        ...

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
        ...

    def record_tool_execution(
        self,
        record: ToolExecutionRecord,
        *,
        tenant_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
    ) -> None:
        ...


def _format_vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _hybrid_score(query: str, vector_sim: float, section_title: str, content: str) -> float:
    content_lexical = keyword_overlap_score(query, content)
    title_lexical = keyword_overlap_score(query, section_title)
    lexical = min(1.0, content_lexical + 0.35 * title_lexical)
    return round(min(1.0, 0.40 * vector_sim + 0.60 * lexical), 4)
