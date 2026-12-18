from ..config import Settings
from ..llm import active_response_mode, generate_grounded_response
from ..models import ChatResponse, OrderRecord
from ..repository import DataRepository
from .coordinator import extract_order_code

STATUS_LABELS = {
    "en_preparacion": "En preparación",
    "listo_para_retiro": "Listo para retiro en módulo",
    "en_ruta": "En ruta de entrega",
    "entregado": "Entregado",
    "retrasado": "Retrasado",
    "incidencia_reportada": "Incidencia reportada",
    "cancelado": "Cancelado",
}


def lookup_order(order_code: str, repo: DataRepository) -> OrderRecord | None:
    """Función tipada para consultar un pedido ficticio en base de datos sin inferir estados."""
    return repo.get_order(order_code)


def handle_orders_query(query: str, repo: DataRepository, settings: Settings) -> ChatResponse:
    """Responde consultas de estado de pedidos ficticios usando únicamente datos reales de BD."""
    mode = active_response_mode(settings)
    code = extract_order_code(query)

    if not code:
        return ChatResponse(
            answer=(
                "Para consultar el estado de un pedido ficticio necesito su código con formato `LYX-XXXX` "
                "(por ejemplo, `LYX-1001` o `LYX-1004`). También puedes usar el buscador de pedidos en pantalla."
            ),
            intent="orders",
            mode=mode,
            sources=[],
            escalated=False,
        )

    order = lookup_order(code, repo)
    if not order:
        return ChatResponse(
            answer=(
                f"No encontré ningún pedido ficticio registrado con el código **{code}**. "
                "Verifica que el código sea correcto o escala la consulta a soporte para revisión manual."
            ),
            intent="orders",
            mode=mode,
            sources=[],
            escalated=True,
            escalation_reason=f"Código de pedido {code} no encontrado en registros de demostración.",
        )

    status_label = STATUS_LABELS.get(order.status, order.status)
    items_text = ", ".join(f"{item.qty}x {item.name}" for item in order.items) or "Sin detalle de artículos"
    eta_text = order.estimated_delivery.isoformat() if order.estimated_delivery else "Por confirmar"

    structured_facts = (
        f"Pedido: {order.code}\n"
        f"Estado: {status_label} ({order.status})\n"
        f"Distrito: {order.district}\n"
        f"Fecha estimada: {eta_text}\n"
        f"Artículos: {items_text}\n"
        f"Nota operativa: {order.tracking_note}"
    )

    fallback_answer = (
        f"Resultado para el pedido ficticio **{order.code}**:\n"
        f"- **Estado actual:** {status_label} (`{order.status}`)\n"
        f"- **Distrito de entrega:** {order.district}\n"
        f"- **Fecha estimada:** {eta_text}\n"
        f"- **Artículos:** {items_text}\n"
        f"- **Detalle operativo:** {order.tracking_note}"
    )

    if mode == "llm":
        try:
            answer = generate_grounded_response(query, structured_facts, settings)
        except Exception:
            mode = "demo"
            answer = fallback_answer
    else:
        answer = fallback_answer

    escalated = order.status in ("retrasado", "incidencia_reportada")
    escalation_reason = (
        f"El pedido {order.code} presenta estado '{status_label}' y puede requerir atención humana."
        if escalated
        else None
    )

    return ChatResponse(
        answer=answer,
        intent="orders",
        mode=mode,
        sources=[],
        escalated=escalated,
        escalation_reason=escalation_reason,
        order_data=order,
    )
