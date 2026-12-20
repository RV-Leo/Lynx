from pathlib import Path
from time import perf_counter
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from .agents.coordinator import classify_intent
from .agents.logistics_agent import handle_logistics_query
from .agents.orders_agent import handle_orders_query
from .agents.policies_agent import handle_policies_query
from .config import settings
from .documents_pipeline import DocumentValidationError, build_pdf_document, slug_from_filename
from .llm import active_response_mode
from .models import (
    ChatRequest,
    ChatResponse,
    DocumentDetail,
    DocumentSummary,
    HealthResponse,
    LogisticsSummary,
    OrderRecord,
)
from .repository import DataRepository, DatabaseUnavailableError, PostgresRepository


def get_repository() -> DataRepository:
    """Provee el repositorio activo (PostgreSQL por defecto)."""
    return PostgresRepository(settings.database_url)


def create_app() -> FastAPI:
    app = FastAPI(
        title="Lynx AI Service",
        description="Servicio de RAG, clasificación de consultas y herramientas de demostración.",
        version="1.0.0",
    )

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
        return HealthResponse(
            status="ok" if ok else "degraded",
            database="connected" if ok else "unavailable",
            mode=active_response_mode(settings),
            documents_indexed=count,
            detail=detail,
        )

    @app.post("/chat", response_model=ChatResponse)
    def chat(payload: ChatRequest, repo: DataRepository = Depends(get_repository)) -> ChatResponse:
        started = perf_counter()
        intent = classify_intent(payload.message)
        if intent == "orders":
            result = handle_orders_query(payload.message, repo, settings)
        elif intent == "logistics":
            result = handle_logistics_query(repo, settings, payload.message)
        else:
            result = handle_policies_query(payload.message, repo, settings)
        trace = getattr(repo, "record_query_trace", None)
        if callable(trace):
            trace(payload.message, [s.chunk_id for s in result.sources if s.chunk_id is not None],
                  result.answer, settings.llm_model if result.mode == "llm" else "demo", int((perf_counter()-started)*1000))
        return result

    @app.get("/orders/{code}", response_model=OrderRecord)
    def get_order(code: str, repo: DataRepository = Depends(get_repository)) -> OrderRecord:
        order = repo.get_order(code)
        if not order:
            raise HTTPException(
                status_code=404,
                detail=f"No se encontró el pedido ficticio '{code.upper()}'.",
            )
        return order

    @app.get("/metrics", response_model=LogisticsSummary)
    def get_metrics(repo: DataRepository = Depends(get_repository)) -> LogisticsSummary:
        return repo.get_logistics_summary()

    @app.get("/documents", response_model=list[DocumentSummary])
    def list_documents(repo: DataRepository = Depends(get_repository)) -> list[DocumentSummary]:
        return repo.list_documents()

    @app.get("/documents/{slug}", response_model=DocumentDetail)
    def get_document(slug: str, repo: DataRepository = Depends(get_repository)) -> DocumentDetail:
        getter = getattr(repo, "get_document_ref", repo.get_document)
        doc = getter(slug)
        if not doc:
            raise HTTPException(status_code=404, detail="Documento de demostración no encontrado.")
        return doc

    @app.post("/v1/documents", response_model=DocumentDetail, status_code=201)
    async def upload_document(file: UploadFile = File(...), repo: DataRepository = Depends(get_repository)) -> DocumentDetail:
        data = await file.read(10 * 1024 * 1024 + 1)
        try:
            parsed, chunks = build_pdf_document(data=data, filename=file.filename or "", content_type=file.content_type,
                                                slug=slug_from_filename(file.filename or ""))
        except DocumentValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        uploads = Path(settings.uploads_dir)
        uploads.mkdir(parents=True, exist_ok=True)
        saved = repo.save_indexed_document(parsed, chunks, storage_path=None)
        return saved

    @app.get("/v1/documents", response_model=list[DocumentSummary])
    def list_documents_v1(repo: DataRepository = Depends(get_repository)) -> list[DocumentSummary]:
        return repo.list_documents()

    @app.get("/v1/documents/{doc_ref}", response_model=DocumentDetail)
    def get_document_v1(doc_ref: str, repo: DataRepository = Depends(get_repository)) -> DocumentDetail:
        doc = repo.get_document_ref(doc_ref)
        if not doc:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        return doc

    @app.put("/v1/documents/{doc_id}", response_model=DocumentDetail)
    async def replace_document_v1(doc_id: int, file: UploadFile = File(...), repo: DataRepository = Depends(get_repository)) -> DocumentDetail:
        current = repo.get_document_ref(str(doc_id))
        if not current:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        if current.is_demo:
            raise HTTPException(status_code=409, detail="Los documentos semilla no se pueden reemplazar.")
        data = await file.read(10 * 1024 * 1024 + 1)
        try:
            parsed, chunks = build_pdf_document(data=data, filename=file.filename or "", content_type=file.content_type,
                                                slug=current.slug)
        except DocumentValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return repo.save_indexed_document(parsed, chunks, replace_id=doc_id)

    @app.delete("/v1/documents/{doc_id}", status_code=204)
    def delete_document_v1(doc_id: int, repo: DataRepository = Depends(get_repository)) -> None:
        current = repo.get_document_ref(str(doc_id))
        if not current:
            raise HTTPException(status_code=404, detail="Documento no encontrado.")
        if current.is_demo:
            raise HTTPException(status_code=409, detail="Los documentos semilla no se pueden eliminar.")
        repo.delete_document(str(doc_id))

    return app


app = create_app()
