from datetime import date, datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


IntentType = Literal["policies", "orders", "logistics", "claims", "handoff"]
ResponseMode = Literal["demo", "llm"]
DocumentStatus = Literal["indexando", "listo", "error", "archivado"]
VersionStatus = Literal["indexando", "vigente", "archivada", "error"]


class SourceCitation(BaseModel):
    """Referencia a un fragmento de documento indexado."""

    document_slug: str
    document_title: str
    section_title: str
    score: float = Field(ge=0.0, le=1.0)
    excerpt: str
    page_number: int = 1
    chunk_id: Optional[int] = None
    version_number: int = 1


class OrderTimelineStep(BaseModel):
    stage: str
    label: str
    done: bool = False
    at: Optional[str] = None
    note: str = ""


class OrderItem(BaseModel):
    """Artículo dentro de un pedido ficticio."""

    sku: str
    name: str
    category: str = "general"
    qty: int
    price_pen: float


class OrderRecord(BaseModel):
    """Pedido ficticio almacenado en base de datos."""

    id: Optional[str] = None
    tenant_id: Optional[str] = None
    code: str
    customer_alias: str
    customer_email_masked: str = ""
    customer_phone_masked: str = ""
    status: str
    district: str
    address_masked: str = ""
    items: list[OrderItem] = Field(default_factory=list)
    total_pen: float
    estimated_delivery: Optional[date] = None
    last_update: Optional[datetime] = None
    tracking_note: str
    timeline: list[OrderTimelineStep] = Field(default_factory=list)


class LogisticsMetricRecord(BaseModel):
    """Indicadores logísticos calculados desde pedidos e incidencias."""

    metric_date: date
    pending_orders: int
    in_transit_orders: int
    delayed_orders: int
    delivered_today: int
    open_incidents: int
    on_time_rate: float
    notes: str


class LogisticsIncidentRecord(BaseModel):
    """Incidencia logística editable."""

    id: str | int
    order_code: Optional[str] = None
    category: str
    severity: Literal["baja", "media", "alta"] | str
    status: Literal["abierta", "en_revision", "resuelta"] | str
    summary: str
    suggested_action: str = ""
    reported_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None


class LogisticsSummary(BaseModel):
    """Resumen de indicadores e incidencias logísticas."""

    latest_metric: Optional[LogisticsMetricRecord] = None
    recent_incidents: list[LogisticsIncidentRecord] = Field(default_factory=list)


class ClaimRecord(BaseModel):
    """Reclamo o ticket derivado a un agente humano."""

    id: Optional[str] = None
    tracking_code: str
    record_type: Literal["reclamo", "ticket_derivado"] = "reclamo"
    order_code: Optional[str] = None
    conversation_id: Optional[str] = None
    claim_type: str
    status: Literal["abierto", "en_revision", "resuelto", "cerrado"] = "abierto"
    priority: Literal["baja", "media", "alta"] = "media"
    description: str
    conversation_summary: str = ""
    customer_contact_masked: str = ""
    created_at: Optional[datetime] = None


class ToolExecutionRecord(BaseModel):
    """Registro de ejecución de una herramienta del agente."""

    tool_name: str
    arguments_masked: dict[str, Any] = Field(default_factory=dict)
    result_summary: str = ""
    requires_confirmation: bool = False
    confirmed: bool = False
    status: Literal["pending_confirmation", "executed", "cancelled", "error"] = "executed"
    latency_ms: int = 0


class PendingActionConfirmation(BaseModel):
    """Acción que modifica datos y espera confirmación explícita del cliente."""

    action_id: str
    tool_name: Literal["crear_reclamo", "derivar_a_humano"]
    summary: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class TenantSettings(BaseModel):
    """Configuración del negocio y del asistente."""

    id: str
    slug: str
    name: str
    industry: str = ""
    public_key: str
    assistant_name: str = "Lynx"
    assistant_tone: str = "cercano y claro"
    welcome_message: str = "¡Hola! ¿En qué te ayudo hoy?"
    primary_color: str = "#0F766E"
    secondary_color: str = "#F59E0B"
    background_color: str = "#F8FAFC"
    allowed_domains: list[str] = Field(default_factory=list)
    escalation_threshold: float = 0.30
    is_demo: bool = True


class ChatHistoryMessage(BaseModel):
    """Mensaje previo en la sesión de chat."""

    role: Literal["user", "assistant", "tool", "system"]
    content: str


class ChatRequest(BaseModel):
    """Solicitud de conversación hacia el servicio de IA."""

    message: str = Field(min_length=1, max_length=600)
    session_id: Optional[str] = None
    tenant_id: Optional[str] = None
    channel: Literal["admin", "widget", "api"] = "admin"
    history: list[ChatHistoryMessage] = Field(default_factory=list)
    confirm_action: Optional[dict[str, Any]] = None


class ChatResponse(BaseModel):
    """Respuesta estructurada del asistente Lynx."""

    answer: str
    intent: IntentType
    mode: ResponseMode
    provider: str = "demo"
    model: str = "demo"
    embedding_model: str = "local-hash-384"
    sources: list[SourceCitation] = Field(default_factory=list)
    escalated: bool = False
    escalation_reason: Optional[str] = None
    answered: bool = True
    suggested_topic: Optional[str] = None
    order_data: Optional[OrderRecord] = None
    metrics_data: Optional[LogisticsSummary] = None
    claim_data: Optional[ClaimRecord] = None
    tool_executions: list[ToolExecutionRecord] = Field(default_factory=list)
    pending_confirmation: Optional[PendingActionConfirmation] = None
    latency_ms: int = 0


class DocumentPage(BaseModel):
    """Texto de una página, tratado siempre como dato y nunca como instrucción."""

    page: int
    title: str = ""
    text: str = ""


class DocumentVersionSummary(BaseModel):
    """Versión histórica de un documento."""

    id: str | int
    version_number: int
    status: VersionStatus
    title: str
    filename: str = ""
    page_count: int = 1
    effective_date: Optional[date] = None
    storage_path: Optional[str] = None
    created_at: Optional[datetime] = None


class DocumentSummary(BaseModel):
    """Resumen de un documento lógico."""

    id: str | int = 0
    tenant_id: Optional[str] = None
    slug: str
    title: str
    category: str
    is_demo: bool = True
    status: DocumentStatus = "listo"
    page_count: int = 1
    filename: str = ""
    version_number: int = 1
    effective_date: Optional[date] = None
    storage_backend: str = "local"
    updated_at: Optional[datetime] = None
    archived_at: Optional[datetime] = None
    error_message: Optional[str] = None


class DocumentDetail(DocumentSummary):
    """Contenido completo de la versión vigente de un documento."""

    content: str
    pages: list[DocumentPage] = Field(default_factory=list)
    versions: list[DocumentVersionSummary] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Estado de salud del servicio de IA."""

    status: Literal["ok", "degraded"]
    database: Literal["connected", "unavailable"]
    mode: ResponseMode
    llm_provider: str = "demo"
    llm_model: str = "demo"
    embedding_provider: str = "local"
    embedding_model: str = "local-hash-384"
    storage_backend: str = "local"
    documents_indexed: int = 0
    detail: Optional[str] = None


class ChunkRecord(BaseModel):
    """Fragmento de documento con su vector de embedding."""

    document_slug: str
    document_title: str
    section_title: str
    chunk_index: int
    content: str
    embedding: list[float]
    token_count: int = 0
    page_number: int = 1
    chunk_id: Optional[int] = None
    version_number: int = 1
    metadata: dict[str, Any] = Field(default_factory=dict)
