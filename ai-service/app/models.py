from datetime import date, datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


IntentType = Literal["policies", "orders", "logistics"]
ResponseMode = Literal["demo", "llm"]


class SourceCitation(BaseModel):
    """Referencia a un fragmento de documento de demostración."""

    document_slug: str
    document_title: str
    section_title: str
    score: float = Field(ge=0.0, le=1.0)
    excerpt: str
    page_number: int = 1
    chunk_id: Optional[int] = None


class OrderItem(BaseModel):
    """Artículo dentro de un pedido ficticio."""

    sku: str
    name: str
    qty: int
    price_pen: float


class OrderRecord(BaseModel):
    """Pedido ficticio almacenado en base de datos."""

    code: str
    customer_alias: str
    status: str
    district: str
    items: list[OrderItem] = Field(default_factory=list)
    total_pen: float
    estimated_delivery: Optional[date] = None
    last_update: Optional[datetime] = None
    tracking_note: str


class LogisticsMetricRecord(BaseModel):
    """Indicadores logísticos diarios de demostración."""

    metric_date: date
    pending_orders: int
    in_transit_orders: int
    delayed_orders: int
    delivered_today: int
    open_incidents: int
    on_time_rate: float
    notes: str


class LogisticsIncidentRecord(BaseModel):
    """Incidencia logística ficticia."""

    id: int
    order_code: Optional[str] = None
    category: str
    severity: str
    status: str
    summary: str
    reported_at: Optional[datetime] = None


class LogisticsSummary(BaseModel):
    """Resumen de indicadores e incidencias logísticas."""

    latest_metric: Optional[LogisticsMetricRecord] = None
    recent_incidents: list[LogisticsIncidentRecord] = Field(default_factory=list)


class ChatHistoryMessage(BaseModel):
    """Mensaje previo en la sesión de chat."""

    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """Solicitud de conversación hacia el servicio de IA."""

    message: str = Field(min_length=1, max_length=600)
    session_id: Optional[str] = None
    history: list[ChatHistoryMessage] = Field(default_factory=list)


class ChatResponse(BaseModel):
    """Respuesta estructurada del asistente Lynx."""

    answer: str
    intent: IntentType
    mode: ResponseMode
    sources: list[SourceCitation] = Field(default_factory=list)
    escalated: bool = False
    escalation_reason: Optional[str] = None
    order_data: Optional[OrderRecord] = None
    metrics_data: Optional[LogisticsSummary] = None


class DocumentPage(BaseModel):
    """Texto de una página, tratado siempre como dato y nunca como instrucción."""

    page: int
    title: str = ""
    text: str = ""


class DocumentSummary(BaseModel):
    """Resumen de un documento de demostración o subido por un trabajador."""

    id: int = 0
    slug: str
    title: str
    category: str
    is_demo: bool = True
    status: Literal["indexando", "listo", "error"] = "listo"
    page_count: int = 1
    filename: str = ""
    updated_at: Optional[datetime] = None
    error_message: Optional[str] = None


class DocumentDetail(DocumentSummary):
    """Contenido completo de un documento, con texto por página."""

    content: str
    pages: list[DocumentPage] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Estado de salud del servicio de IA."""

    status: Literal["ok", "degraded"]
    database: Literal["connected", "unavailable"]
    mode: ResponseMode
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
    page_number: int = 1
    chunk_id: Optional[int] = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class QueryTrace(BaseModel):
    """Registro de una consulta para auditoría de la demostración."""

    question: str
    chunk_ids: list[int] = Field(default_factory=list)
    answer: str
    model: str
    latency_ms: int
