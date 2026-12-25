from datetime import date
import json
from time import perf_counter
from typing import Optional
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse

from .agents.coordinator import classify_intent, detect_claim_type, extract_order_code
from .agents.logistics_agent import handle_logistics_query
from .agents.orders_agent import STATUS_LABELS, handle_orders_query
from .agents.policies_agent import handle_policies_query
from .agents.tools import (
    TOOL_DECLARATIONS,
    execute_crear_reclamo,
    execute_derivar_a_humano,
    prepare_crear_reclamo,
    prepare_derivar_a_humano,
    tool_consultar_pedido,
)
from .config import settings
from .documents_pipeline import DocumentValidationError, build_pdf_document, slug_from_filename
from .llm import active_response_mode
from .models import (
    ChatRequest,
    ChatResponse,
    DocumentDetail,
    DocumentSummary,
    DocumentVersionSummary,
    HealthResponse,
    LogisticsSummary,
    OrderRecord,
)
from .repository import DataRepository, DatabaseUnavailableError, PostgresRepository
from .storage import DocumentStorage


def get_repository() -> DataRepository:
    """Provee el repositorio activo (PostgreSQL / Supabase por defecto)."""
    return PostgresRepository(settings.database_url)


def _resolve_tenant(tenant_id_param: Optional[str], header_tenant: Optional[str]) -> str:
    return (tenant_id_param or header_tenant or settings.default_tenant_id).strip()


def _parse_effective_date(raw: Optional[str]) -> Optional[date]:
    if not raw or not raw.strip():
        return None
    try:
        return date.fromisoformat(raw.strip()[:10])
    except ValueError:
        raise HTTPException(status_code=400, detail="Fecha de vigencia inválida (usa YYYY-MM-DD).")


def create_app() -> FastAPI:
    app = FastAPI(
        title="Lynx AI Service",
        description="Motor RAG multi-negocio, versionado de documentos, herramientas del agente y trazabilidad.",
        version="2.0.0",
    )
    storage = DocumentStorage(settings)

    @app.exception_handler(DatabaseUnavailableError)
    async def db_unavailable_handler(_request: Request, exc: DatabaseUnavailableError) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={
                "error": "database_unavailable",
                "message": "La base de datos no está disponible en este momento.",
                "detail": str(exc),
            },
        )

    @app.get("/health", response_model=HealthResponse)
    def health(repo: DataRepository = Depends(get_repository)) -> HealthResponse:
        ok, count, detail = repo.check_health()
        mode = active_response_mode(settings)
        return HealthResponse(
            status="ok" if ok else "degraded",
            database="connected" if ok else "unavailable",
            mode=mode,
            llm_provider=settings.llm_provider if mode == "llm" else "demo",
            llm_model=settings.llm_model if mode == "llm" else "demo",
            embedding_provider=settings.embedding_provider,
            embedding_model=settings.embedding_model,
            storage_backend="supabase" if storage.uses_supabase else "local",
            documents_indexed=count,
            detail=detail,
        )

    @app.get("/tools")
    def list_tools() -> dict:
        return {"tools": TOOL_DECLARATIONS}

    def _run_chat(payload: ChatRequest, repo: DataRepository, tenant_id: str) -> ChatResponse:
        started = perf_counter()
        tenant_settings = repo.get_tenant_settings(tenant_id) if hasattr(repo, "get_tenant_settings") else None
        mode = active_response_mode(settings)
        provider = settings.llm_provider if mode == "llm" else "demo"
        model = settings.llm_model if mode == "llm" else "demo"

        # 1. Si viene una confirmación explícita del cliente para una acción con efecto secundario
        if payload.confirm_action:
            action = payload.confirm_action
            tool_name = action.get("tool_name")
            args = action.get("arguments") or {}
            if tool_name == "crear_reclamo":
                claim, tool_log = execute_crear_reclamo(
                    codigo=args.get("codigo"),
                    tipo=args.get("tipo", "otro"),
                    descripcion=args.get("descripcion", payload.message),
                    history=payload.history,
                    latest_message=payload.message,
                    repo=repo,
                    tenant_id=tenant_id,
                )
                result = ChatResponse(
                    answer=(
                        f"Listo, registré tu reclamo con el número de seguimiento **{claim.tracking_code}**.\n"
                        f"- **Tipo:** {claim.claim_type}\n"
                        f"- **Pedido:** {claim.order_code or 'No especificado'}\n"
                        f"- **Estado:** {claim.status}\n\n"
                        "Nuestro equipo revisará tu caso y te contactará a la brevedad."
                    ),
                    intent="claims",
                    mode=mode,
                    provider=provider,
                    model=model,
                    embedding_model=settings.embedding_model,
                    claim_data=claim,
                    tool_executions=[tool_log],
                    escalated=False,
                    answered=True,
                )
            elif tool_name == "derivar_a_humano":
                claim, tool_log = execute_derivar_a_humano(
                    motivo=args.get("motivo", payload.message),
                    history=payload.history,
                    latest_message=payload.message,
                    repo=repo,
                    tenant_id=tenant_id,
                    order_code=extract_order_code(payload.message),
                )
                result = ChatResponse(
                    answer=(
                        f"Perfecto, creé el ticket **{claim.tracking_code}** y adjunté el resumen de nuestra conversación.\n"
                        f"- **Motivo:** {claim.description}\n"
                        f"- **Estado:** {claim.status}\n\n"
                        "Un agente humano continuará tu atención desde la bandeja de soporte."
                    ),
                    intent="handoff",
                    mode=mode,
                    provider=provider,
                    model=model,
                    embedding_model=settings.embedding_model,
                    claim_data=claim,
                    tool_executions=[tool_log],
                    escalated=True,
                    answered=True,
                )
            else:
                raise HTTPException(status_code=400, detail="Acción de confirmación no soportada.")
        else:
            intent = classify_intent(payload.message)
            if intent == "claims":
                code = extract_order_code(payload.message)
                claim_type = detect_claim_type(payload.message)
                pending, tool_log = prepare_crear_reclamo(
                    codigo=code,
                    tipo=claim_type,
                    descripcion=payload.message,
                    repo=repo,
                    tenant_id=tenant_id,
                )
                result = ChatResponse(
                    answer=(
                        "Puedo registrar tu reclamo ahora mismo, pero antes necesito tu **confirmación** "
                        "porque esta acción crea un registro en el sistema:\n"
                        f"- {pending.summary}"
                    ),
                    intent="claims",
                    mode=mode,
                    provider=provider,
                    model=model,
                    embedding_model=settings.embedding_model,
                    tool_executions=[tool_log],
                    pending_confirmation=pending,
                    answered=True,
                )
            elif intent == "handoff":
                pending, tool_log = prepare_derivar_a_humano(
                    motivo=payload.message,
                    repo=repo,
                    tenant_id=tenant_id,
                )
                result = ChatResponse(
                    answer=(
                        "Claro, puedo derivar tu caso a un agente humano con el resumen de esta conversación. "
                        "Por favor **confirma** para generar el ticket de atención."
                    ),
                    intent="handoff",
                    mode=mode,
                    provider=provider,
                    model=model,
                    embedding_model=settings.embedding_model,
                    tool_executions=[tool_log],
                    pending_confirmation=pending,
                    escalated=True,
                    answered=True,
                )
            elif intent == "orders":
                code = extract_order_code(payload.message)
                if code:
                    order, tool_log = tool_consultar_pedido(code, repo, tenant_id=tenant_id)
                    result = handle_orders_query(payload.message, repo, settings, tenant_id=tenant_id)
                    result.tool_executions.append(tool_log)
                    if order:
                        status_label = STATUS_LABELS.get(order.status, order.status)
                        tool_log.result_summary = f"Pedido {order.code} ({status_label}) consultado."
                else:
                    result = handle_orders_query(payload.message, repo, settings, tenant_id=tenant_id)
            elif intent == "logistics":
                result = handle_logistics_query(repo, settings, payload.message, tenant_id=tenant_id)
            else:
                result = handle_policies_query(
                    payload.message,
                    repo,
                    settings,
                    tenant_id=tenant_id,
                    tenant_settings=tenant_settings,
                )

        latency_ms = int((perf_counter() - started) * 1000)
        result.latency_ms = latency_ms

        trace = getattr(repo, "record_query_trace", None)
        if callable(trace):
            top_score = max((s.score for s in result.sources), default=0.0)
            trace(
                payload.message,
                [s.chunk_id for s in result.sources if s.chunk_id is not None],
                result.answer,
                result.model,
                latency_ms,
                tenant_id=tenant_id,
                intent=result.intent,
                provider=result.provider,
                mode=result.mode,
                top_score=top_score,
                answered=result.answered,
                escalated=result.escalated,
                suggested_topic=result.suggested_topic,
                sources_snapshot=[
                    {
                        "document_slug": s.document_slug,
                        "document_title": s.document_title,
                        "section_title": s.section_title,
                        "page_number": s.page_number,
                        "score": s.score,
                    }
                    for s in result.sources
                ],
                tool_executions=[t.model_dump() for t in result.tool_executions],
            )
        return result

    @app.post("/chat", response_model=ChatResponse)
    def chat(
        payload: ChatRequest,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> ChatResponse:
        tenant_id = _resolve_tenant(payload.tenant_id, x_tenant_id)
        return _run_chat(payload, repo, tenant_id)

    @app.post("/chat/stream")
    def chat_stream(
        payload: ChatRequest,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> StreamingResponse:
        tenant_id = _resolve_tenant(payload.tenant_id, x_tenant_id)
        result = _run_chat(payload, repo, tenant_id)

        def event_generator():
            words = result.answer.split(" ")
            chunk_size = 4
            for i in range(0, len(words), chunk_size):
                piece = " ".join(words[i : i + chunk_size])
                if i + chunk_size < len(words):
                    piece += " "
                yield f"event: delta\ndata: {json.dumps({'text': piece}, ensure_ascii=False)}\n\n"
            yield f"event: done\ndata: {json.dumps(result.model_dump(mode='json'), ensure_ascii=False)}\n\n"

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    @app.get("/orders/{code}", response_model=OrderRecord)
    def get_order(
        code: str,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> OrderRecord:
        order = repo.get_order(code, tenant_id=_resolve_tenant(None, x_tenant_id))
        if not order:
            raise HTTPException(status_code=404, detail=f"No se encontró el pedido '{code.upper()}'.")
        return order

    @app.get("/metrics", response_model=LogisticsSummary)
    def get_metrics(
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> LogisticsSummary:
        return repo.get_logistics_summary(tenant_id=_resolve_tenant(None, x_tenant_id))

    @app.get("/documents", response_model=list[DocumentSummary])
    @app.get("/v1/documents", response_model=list[DocumentSummary])
    def list_documents(
        include_archived: bool = Query(default=True),
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> list[DocumentSummary]:
        return repo.list_documents(
            tenant_id=_resolve_tenant(None, x_tenant_id),
            include_archived=include_archived,
        )

    @app.get("/documents/{doc_ref}", response_model=DocumentDetail)
    @app.get("/v1/documents/{doc_ref}", response_model=DocumentDetail)
    def get_document(
        doc_ref: str,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> DocumentDetail:
        tid = _resolve_tenant(None, x_tenant_id)
        getter = getattr(repo, "get_document_ref", repo.get_document)
        doc = getter(doc_ref, tenant_id=tid)
        if not doc:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        return doc

    @app.get("/v1/documents/{doc_ref}/versions", response_model=list[DocumentVersionSummary])
    def list_document_versions(
        doc_ref: str,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> list[DocumentVersionSummary]:
        return repo.get_document_versions(doc_ref, tenant_id=_resolve_tenant(None, x_tenant_id))

    @app.post("/v1/documents", response_model=DocumentDetail, status_code=201)
    async def upload_document(
        file: UploadFile = File(...),
        title: Optional[str] = Form(default=None),
        category: Optional[str] = Form(default="politicas"),
        effective_date: Optional[str] = Form(default=None),
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> DocumentDetail:
        tid = _resolve_tenant(None, x_tenant_id)
        eff_date = _parse_effective_date(effective_date)
        data = await file.read(settings.max_pdf_bytes + 1)
        slug = slug_from_filename(file.filename or "")
        try:
            parsed, chunks = build_pdf_document(
                data=data,
                filename=file.filename or "",
                content_type=file.content_type,
                slug=slug,
                title_override=title,
                category=category or "politicas",
                effective_date=eff_date,
                version_number=1,
            )
        except DocumentValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        storage_path, backend = storage.upload_pdf(
            tenant_id=tid,
            doc_slug=slug,
            version_number=1,
            safe_filename=parsed.filename,
            data=data,
        )
        return repo.save_indexed_document(
            parsed,
            chunks,
            tenant_id=tid,
            storage_path=storage_path,
            storage_backend=backend,
        )

    @app.put("/v1/documents/{doc_id}", response_model=DocumentDetail)
    async def replace_document_v1(
        doc_id: str,
        file: UploadFile = File(...),
        title: Optional[str] = Form(default=None),
        category: Optional[str] = Form(default=None),
        effective_date: Optional[str] = Form(default=None),
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> DocumentDetail:
        tid = _resolve_tenant(None, x_tenant_id)
        current = repo.get_document_ref(doc_id, tenant_id=tid)
        if not current:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        eff_date = _parse_effective_date(effective_date) or current.effective_date
        next_version = (current.version_number or 1) + 1
        data = await file.read(settings.max_pdf_bytes + 1)
        try:
            parsed, chunks = build_pdf_document(
                data=data,
                filename=file.filename or "",
                content_type=file.content_type,
                slug=current.slug,
                title_override=title or current.title,
                category=category or current.category,
                effective_date=eff_date,
                version_number=next_version,
                is_demo=current.is_demo,
            )
        except DocumentValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        storage_path, backend = storage.upload_pdf(
            tenant_id=tid,
            doc_slug=current.slug,
            version_number=next_version,
            safe_filename=parsed.filename,
            data=data,
        )
        return repo.save_indexed_document(
            parsed,
            chunks,
            tenant_id=tid,
            storage_path=storage_path,
            storage_backend=backend,
            replace_id=str(current.id),
        )

    @app.post("/v1/documents/{doc_id}/archive", response_model=DocumentDetail)
    def archive_document_v1(
        doc_id: str,
        archived: bool = Query(default=True),
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> DocumentDetail:
        tid = _resolve_tenant(None, x_tenant_id)
        updated = repo.archive_document(doc_id, archived=archived, tenant_id=tid)
        if not updated:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        return updated

    @app.delete("/v1/documents/{doc_id}", status_code=204)
    def delete_document_v1(
        doc_id: str,
        x_tenant_id: Optional[str] = Header(default=None),
        repo: DataRepository = Depends(get_repository),
    ) -> None:
        tid = _resolve_tenant(None, x_tenant_id)
        current = repo.get_document_ref(doc_id, tenant_id=tid)
        if not current:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        if current.is_demo:
            raise HTTPException(status_code=409, detail="Los documentos base se archivan, no se eliminan.")
        repo.delete_document(str(current.id), tenant_id=tid)

    return app


app = create_app()
