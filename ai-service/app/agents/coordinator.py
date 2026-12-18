import re
from ..embeddings import normalize_text
from ..models import IntentType

ORDER_CODE_PATTERN = re.compile(r"\bLYX-\d{3,6}\b", re.IGNORECASE)

LOGISTICS_KEYWORDS = (
    "indicador",
    "indicadores",
    "metrica",
    "metricas",
    "pendiente",
    "pendientes",
    "retraso",
    "retrasos",
    "entregados hoy",
    "tasa de entrega",
    "panel logistico",
    "cuantos pedidos",
    "incidencias abiertas",
    "incidencias hay",
    "incidencias hoy",
)

PROCEDURAL_HINTS = (
    "como se",
    "procedimiento",
    "severidad",
    "plazo",
    "politica",
)

ORDER_KEYWORDS = (
    "estado de mi pedido",
    "estado del pedido",
    "consultar pedido",
    "rastrear",
    "seguimiento de pedido",
    "donde esta mi pedido",
)


def extract_order_code(message: str) -> str | None:
    """Extrae un código de pedido ficticio con formato LYX-XXXX si está presente."""
    match = ORDER_CODE_PATTERN.search(message)
    return match.group(0).upper() if match else None


def classify_intent(message: str) -> IntentType:
    """Clasifica la consulta en 'orders', 'logistics' o 'policies'."""
    if extract_order_code(message):
        return "orders"

    normalized = normalize_text(message)

    is_procedural = any(hint in normalized for hint in PROCEDURAL_HINTS)
    if not is_procedural and any(keyword in normalized for keyword in LOGISTICS_KEYWORDS):
        return "logistics"

    if any(keyword in normalized for keyword in ORDER_KEYWORDS):
        return "orders"

    return "policies"
