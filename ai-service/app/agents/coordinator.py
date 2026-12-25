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
    "que fotos",
    "que debo hacer",
)

ORDER_KEYWORDS = (
    "estado de mi pedido",
    "estado del pedido",
    "consultar pedido",
    "rastrear",
    "seguimiento de pedido",
    "donde esta mi pedido",
)

CLAIM_KEYWORDS = (
    "crear reclamo",
    "quiero reclamar",
    "poner un reclamo",
    "registrar un reclamo",
    "hacer un reclamo",
    "abrir un reclamo",
    "levantar un reclamo",
    "iniciar reclamo",
)

HANDOFF_KEYWORDS = (
    "hablar con un humano",
    "hablar con una persona",
    "agente humano",
    "derivar a humano",
    "derivar a un agente",
    "pasar con soporte",
    "atencion humana",
)


def extract_order_code(message: str) -> str | None:
    """Extrae un código de pedido con formato LYX-XXXX si está presente."""
    match = ORDER_CODE_PATTERN.search(message)
    return match.group(0).upper() if match else None


def detect_claim_type(message: str) -> str:
    norm = normalize_text(message)
    if any(w in norm for w in ("danad", "roto", "golpe", "fisura", "abollad")):
        return "producto_danado"
    if any(w in norm for w in ("retras", "demor", "no llega", "tarde")):
        return "retraso_entrega"
    if any(w in norm for w in ("devolucion", "devolver", "reembols")):
        return "devolucion"
    return "otro"


def classify_intent(message: str) -> IntentType:
    """Clasifica la consulta en 'claims', 'handoff', 'orders', 'logistics' o 'policies'."""
    normalized = normalize_text(message)

    if any(keyword in normalized for keyword in HANDOFF_KEYWORDS):
        return "handoff"

    is_procedural = any(hint in normalized for hint in PROCEDURAL_HINTS)
    if not is_procedural and any(keyword in normalized for keyword in CLAIM_KEYWORDS):
        return "claims"

    if extract_order_code(message):
        return "orders"

    if not is_procedural and any(keyword in normalized for keyword in LOGISTICS_KEYWORDS):
        return "logistics"

    if any(keyword in normalized for keyword in ORDER_KEYWORDS):
        return "orders"

    return "policies"
