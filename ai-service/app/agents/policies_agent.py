from ..config import Settings
from ..llm import active_response_mode, generate_grounded_response
from ..models import ChatResponse, SourceCitation
from ..repository import DataRepository


def _build_deterministic_answer(sources: list[SourceCitation]) -> str:
    """Construye una respuesta determinista basada únicamente en los fragmentos recuperados."""
    primary = sources[0]
    lines = [
        f"Según el documento de demostración **{primary.document_title}** (sección *{primary.section_title}*):",
        "",
        primary.excerpt,
    ]
    if len(sources) > 1:
        secondary = sources[1]
        if secondary.document_slug != primary.document_slug or secondary.section_title != primary.section_title:
            lines.extend(
                [
                    "",
                    f"Información complementaria en **{secondary.document_title}** (*{secondary.section_title}*):",
                    secondary.excerpt,
                ]
            )
    lines.extend(
        [
            "",
            "Nota: Respuesta generada en modo de demostración determinista con base en los documentos indexados (sin modelo LLM externo).",
        ]
    )
    return "\n".join(lines)


def handle_policies_query(
    query: str,
    repo: DataRepository,
    settings: Settings,
) -> ChatResponse:
    """Recupera fragmentos relevantes y responde con citas o escala si falta respaldo."""
    candidates = repo.search_chunks(query, top_k=settings.rag_top_k)
    relevant = [item for item in candidates if item.score >= settings.rag_min_score]
    mode = active_response_mode(settings)

    if not relevant:
        return ChatResponse(
            answer=(
                "No encontré respaldo suficiente en los documentos de demostración disponibles para responder "
                "esa consulta con certeza. Para evitar inventar información, te recomiendo **escalar la consulta** "
                "a un agente humano de soporte."
            ),
            intent="policies",
            mode=mode,
            sources=[],
            escalated=True,
            escalation_reason="Sin respaldo documental suficiente sobre el tema consultado.",
        )

    top_sources = relevant[:3]
    if mode == "llm":
        context = "\n\n".join(
            f"[Fuente {idx}: {src.document_title} | Sección: {src.section_title}]\n{src.excerpt}"
            for idx, src in enumerate(top_sources, start=1)
        )
        try:
            answer = generate_grounded_response(query, context, settings)
        except Exception:
            mode = "demo"
            answer = _build_deterministic_answer(top_sources)
    else:
        answer = _build_deterministic_answer(top_sources)

    return ChatResponse(
        answer=answer,
        intent="policies",
        mode=mode,
        sources=top_sources,
        escalated=False,
    )
