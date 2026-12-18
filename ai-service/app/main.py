from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from .agents.coordinator import classify_intent
from .agents.logistics_agent import handle_logistics_query
from .agents.orders_agent import handle_orders_query
from .agents.policies_agent import handle_policies_query
from .config import settings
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
        intent = classify_intent(payload.message)
        if intent == "orders":
            return handle_orders_query(payload.message, repo, settings)
        if intent == "logistics":
            return handle_logistics_query(repo, settings, payload.message)
        return handle_policies_query(payload.message, repo, settings)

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
        doc = repo.get_document(slug)
        if not doc:
            raise HTTPException(status_code=404, detail="Documento de demostración no encontrado.")
        return doc

    return app


app = create_app()
