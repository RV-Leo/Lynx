from ..config import Settings
from ..llm import active_response_mode, generate_grounded_response
from ..models import ChatResponse
from ..repository import DataRepository


def handle_logistics_query(
    repo: DataRepository,
    settings: Settings,
    query: str = "",
    *,
    tenant_id: str | None = None,
) -> ChatResponse:
    """Consulta indicadores logísticos calculados e incidencias desde la base de datos."""
    mode = active_response_mode(settings)
    provider = settings.llm_provider if mode == "llm" else "demo"
    model = settings.llm_model if mode == "llm" else "demo"
    tid = tenant_id or settings.default_tenant_id
    summary = repo.get_logistics_summary(tenant_id=tid)

    if not summary.latest_metric:
        return ChatResponse(
            answer=(
                "No hay indicadores logísticos registrados en este momento. "
                "Te sugiero derivar la consulta al equipo operativo."
            ),
            intent="logistics",
            mode=mode,
            provider=provider,
            model=model,
            embedding_model=settings.embedding_model,
            sources=[],
            escalated=True,
            answered=False,
            suggested_topic="Sin datos logísticos",
            escalation_reason="Sin métricas logísticas disponibles.",
            metrics_data=summary,
        )

    m = summary.latest_metric
    lines = [
        f"Indicadores logísticos actualizados (**{m.metric_date.isoformat()}**):",
        f"- **Pedidos pendientes:** {m.pending_orders}",
        f"- **Pedidos en ruta / despachados:** {m.in_transit_orders}",
        f"- **Pedidos con retraso / incidencia:** {m.delayed_orders}",
        f"- **Entregados:** {m.delivered_today}",
        f"- **Incidencias abiertas o en revisión:** {m.open_incidents}",
        f"- **Tasa de entrega a tiempo:** {m.on_time_rate:.1f}%",
        f"- **Nota:** {m.notes}",
    ]

    if summary.recent_incidents:
        lines.append("")
        lines.append("**Incidencias recientes:**")
        for inc in summary.recent_incidents[:4]:
            ref = f"Pedido {inc.order_code}" if inc.order_code else "Almacén"
            lines.append(f"- [{str(inc.severity).upper()}] {ref} ({inc.status}): {inc.summary}")

    deterministic_text = "\n".join(lines)
    if mode == "llm" and query:
        try:
            answer = generate_grounded_response(query, deterministic_text, settings)
        except Exception:
            mode = "demo"
            provider = "demo"
            model = "demo"
            answer = deterministic_text
    else:
        answer = deterministic_text

    return ChatResponse(
        answer=answer,
        intent="logistics",
        mode=mode,
        provider=provider,
        model=model,
        embedding_model=settings.embedding_model,
        sources=[],
        escalated=False,
        metrics_data=summary,
    )
