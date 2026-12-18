import json
from pathlib import Path
from fastapi.testclient import TestClient
import pytest

from app.config import settings
from app.main import app, get_repository
from app.repository import DatabaseUnavailableError, InMemoryRepository

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


class BrokenDatabaseRepository(InMemoryRepository):
    """Simula caída o indisponibilidad de PostgreSQL."""

    def check_health(self):
        return False, 0, "Conexión rechazada (simulación)"

    def search_chunks(self, query: str, top_k: int = 4):
        raise DatabaseUnavailableError("PostgreSQL no disponible")

    def get_order(self, code: str):
        raise DatabaseUnavailableError("PostgreSQL no disponible")

    def get_logistics_summary(self):
        raise DatabaseUnavailableError("PostgreSQL no disponible")


@pytest.fixture()
def client():
    repo = InMemoryRepository(str(DATA_DIR))
    app.dependency_overrides[get_repository] = lambda: repo
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_eval_questions_policies_and_escalation(client: TestClient):
    eval_path = DATA_DIR / "eval" / "eval_questions.json"
    cases = json.loads(eval_path.read_text(encoding="utf-8"))

    for case in cases:
        resp = client.post("/chat", json={"message": case["question"]})
        assert resp.status_code == 200, f"Fallo en {case['id']}"
        body = resp.json()

        assert body["intent"] == case["expected_intent"], f"Intención incorrecta en {case['id']}"
        assert body["mode"] == "demo"

        if case.get("should_escalate"):
            assert body["escalated"] is True, f"Debió escalar en {case['id']}"
            assert body["sources"] == []
        else:
            assert body["escalated"] is False, f"No debió escalar en {case['id']}"
            if case.get("expected_document_slug"):
                slugs = [src["document_slug"] for src in body["sources"]]
                assert case["expected_document_slug"] in slugs, f"Fuente esperada ausente en {case['id']}: {slugs}"
                sections = " ".join(src["section_title"] for src in body["sources"])
                assert case["expected_section_keyword"].lower() in sections.lower()


def test_order_lookup_valid_and_missing(client: TestClient):
    resp_ok = client.get("/orders/LYX-1001")
    assert resp_ok.status_code == 200
    assert resp_ok.json()["status"] == "en_ruta"
    assert resp_ok.json()["district"] == "Miraflores"

    resp_chat = client.post("/chat", json={"message": "¿Dónde está mi pedido LYX-1004?"})
    assert resp_chat.status_code == 200
    data = resp_chat.json()
    assert data["intent"] == "orders"
    assert data["order_data"]["code"] == "LYX-1004"
    assert data["order_data"]["status"] == "retrasado"
    assert data["escalated"] is True

    resp_missing = client.post("/chat", json={"message": "Consulta pedido LYX-9999"})
    assert resp_missing.status_code == 200
    assert resp_missing.json()["escalated"] is True
    assert resp_missing.json()["order_data"] is None


def test_logistics_metrics_endpoint_and_chat(client: TestClient):
    resp = client.get("/metrics")
    assert resp.status_code == 200
    summary = resp.json()
    assert summary["latest_metric"]["pending_orders"] == 18
    assert summary["latest_metric"]["delayed_orders"] == 4
    assert len(summary["recent_incidents"]) >= 1

    chat_resp = client.post("/chat", json={"message": "Dame los indicadores logísticos de hoy"})
    assert chat_resp.status_code == 200
    assert chat_resp.json()["intent"] == "logistics"
    assert "18" in chat_resp.json()["answer"]


def test_documents_endpoints(client: TestClient):
    list_resp = client.get("/documents")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 4

    doc_resp = client.get("/documents/01_cambios_devoluciones_garantias")
    assert doc_resp.status_code == 200
    assert "30 días calendario" in doc_resp.json()["content"]


def test_database_unavailable_handling():
    broken_repo = BrokenDatabaseRepository(str(DATA_DIR))
    app.dependency_overrides[get_repository] = lambda: broken_repo
    try:
        with TestClient(app) as test_client:
            health_resp = test_client.get("/health")
            assert health_resp.status_code == 200
            assert health_resp.json()["status"] == "degraded"
            assert health_resp.json()["database"] == "unavailable"

            chat_resp = test_client.post("/chat", json={"message": "¿Cómo devuelvo un producto?"})
            assert chat_resp.status_code == 503
            assert chat_resp.json()["error"] == "database_unavailable"
    finally:
        app.dependency_overrides.clear()


def test_real_llm_mode_with_gemini_mock(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": "Según la Política de Cambios, Devoluciones y Garantías (sección Plazos para cambios y devoluciones), tienes 30 días calendario."
                                }
                            ]
                        }
                    }
                ]
            }

    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "llm_api_key", "fake-test-key")
    monkeypatch.setattr(settings, "llm_model", "gemini-2.5-flash")
    monkeypatch.setattr("app.llm.httpx.post", lambda *args, **kwargs: FakeResponse())

    resp = client.post("/chat", json={"message": "¿Cuántos días tengo para cambiar un producto?"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "llm"
    assert "30 días calendario" in body["answer"]
    assert len(body["sources"]) >= 1
