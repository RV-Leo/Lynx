from ..config import Settings
from ..llm import active_response_mode, generate_grounded_response
from ..models import ChatResponse
from ..repository import DataRepository


def handle_logistics_query(repo: DataRepository, settings: Settings, query: str = "") -> ChatResponse:
    """Consulta indicadores logísticos e incidencias ficticias desde la base de datos."""
    mode = active_response_mode(settings)
    summary = repo.get_logistics_summary()

    if not summary.latest_metric:
        return ChatResponse(
            answer=(
                "No hay indicadores logísticos registrados en este momento en la base de datos de demostración. "
                "Te sugiero escalar la consulta al equipo operativo."
            ),
            intent="logistics",
            mode=mode,
            sources=[],
            escalated=True,
            escalation_reason="Sin métricas logísticas disponibles en base de datos.",
            metrics_data=summary,
        )

    m = summary.latest_metric
    lines = [
        f"Indicadores logísticos de demostración (fecha **{m.metric_date.isoformat()}**):",
        f"- **Pedidos pendientes de despacho:** {m.pending_orders}",
        f"- **Pedidos en ruta:** {m.in_transit_orders}",
        f"- **Pedidos con retraso:** {m.delayed_orders}",
        f"- **Entregados hoy:** {m.delivered_today}",
        f"- **Incidencias abiertas:** {m.open_incidents}",
        f"- **Tasa de entrega a tiempo:** {m.on_time_rate:.1f}%",
        f"- **Nota operativa:** {m.notes}",
    ]

    if summary.recent_incidents:
        lines.append("")
        lines.append("Incidencias recientes registradas:")
        for inc in summary.recent_incidents[:3]:
            ref = f"Pedido {inc.order_code}" if inc.order_code else "Almacén"
            lines.append(f"- [{inc.severity.upper()}] {ref} ({inc.status}): {inc.summary}")

    deterministic_text = "\n".join(lines)
    if mode == "llm" and query:
        try:
            answer = generate_grounded_response(query, deterministic_text, settings)
        except Exception:
            mode = "demo"
            answer = deterministic_text
    else:
        answer = deterministic_text

    return ChatResponse(
        answer=answer,
        intent="logistics",
        mode=mode,
        sources=[],
        escalated=False,
        metrics_data=summary,
    )
