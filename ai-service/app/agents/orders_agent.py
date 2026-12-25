from ..config import Settings
from ..llm import active_response_mode, generate_grounded_response
from ..models import ChatResponse, OrderRecord
from ..repository import DataRepository
from .coordinator import extract_order_code

STATUS_LABELS = {
    "recibido": "Recibido",
    "en_preparacion": "En preparación",
    "despachado": "Despachado",
    "listo_para_retiro": "Listo para retiro en módulo",
    "en_ruta": "En ruta de entrega",
    "entregado": "Entregado",
    "retrasado": "Retrasado",
    "incidencia_reportada": "Incidencia reportada",
    "cancelado": "Cancelado",
}


def lookup_order(order_code: str, repo: DataRepository, tenant_id: str | None = None) -> OrderRecord | None:
    """Función tipada para consultar un pedido dentro del tenant actual."""
    return repo.get_order(order_code, tenant_id=tenant_id)


def handle_orders_query(
    query: str,
    repo: DataRepository,
    settings: Settings,
    *,
    tenant_id: str | None = None,
) -> ChatResponse:
    """Responde consultas de estado de pedidos usando únicamente datos reales del negocio."""
    mode = active_response_mode(settings)
    provider = settings.llm_provider if mode == "llm" else "demo"
    model = settings.llm_model if mode == "llm" else "demo"
    tid = tenant_id or settings.default_tenant_id
    code = extract_order_code(query)

    if not code:
        return ChatResponse(
            answer=(
                "Para consultar el estado de un pedido necesito su código con formato `LYX-XXXX` "
                "(por ejemplo, `LYX-1001` o `LYX-1004`)."
            ),
            intent="orders",
            mode=mode,
            provider=provider,
            model=model,
            embedding_model=settings.embedding_model,
            sources=[],
            escalated=False,
        )

    order = lookup_order(code, repo, tenant_id=tid)
    if not order:
        return ChatResponse(
            answer=(
                f"No encontré ningún pedido registrado con el código **{code}**. "
                "Verifica el código o solicita derivación a soporte para revisión manual."
            ),
            intent="orders",
            mode=mode,
            provider=provider,
            model=model,
            embedding_model=settings.embedding_model,
            sources=[],
            escalated=True,
            answered=False,
            suggested_topic="Verificación manual de código de pedido",
            escalation_reason=f"Código de pedido {code} no encontrado.",
        )

    status_label = STATUS_LABELS.get(order.status, order.status)
    items_text = ", ".join(f"{item.qty}x {item.name}" for item in order.items) or "Sin detalle de artículos"
    eta_text = order.estimated_delivery.isoformat() if order.estimated_delivery else "Por confirmar"
    timeline_lines = [
        f"{'✅' if step.done else '⏳'} **{step.label}**" + (f" ({step.note})" if step.note else "")
        for step in order.timeline
    ]

    # Nunca exponer datos personales sensibles (email/teléfono/dirección completa) en el chat público
    structured_facts = (
        f"Pedido: {order.code}\n"
        f"Estado: {status_label} ({order.status})\n"
        f"Distrito: {order.district}\n"
        f"Fecha estimada: {eta_text}\n"
        f"Artículos: {items_text}\n"
        f"Total: S/ {order.total_pen:.2f}\n"
        f"Nota operativa: {order.tracking_note}"
    )

    fallback_answer = (
        f"Estado del pedido **{order.code}**:\n"
        f"- **Estado actual:** {status_label}\n"
        f"- **Distrito de entrega:** {order.district}\n"
        f"- **Fecha estimada:** {eta_text}\n"
        f"- **Artículos:** {items_text}\n"
        f"- **Total:** S/ {order.total_pen:.2f}\n"
        f"- **Detalle operativo:** {order.tracking_note}"
    )
    if timeline_lines:
        fallback_answer += "\n\n**Línea de tiempo:**\n" + "\n".join(f"- {ln}" for ln in timeline_lines)

    if mode == "llm":
        try:
            answer = generate_grounded_response(query, structured_facts, settings)
        except Exception:
            mode = "demo"
            provider = "demo"
            model = "demo"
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
        provider=provider,
        model=model,
        embedding_model=settings.embedding_model,
        sources=[],
        escalated=escalated,
        escalation_reason=escalation_reason,
        order_data=order,
    )
