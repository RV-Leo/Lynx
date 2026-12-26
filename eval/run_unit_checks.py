"""Pruebas automáticas ejecutables con Python stdlib (sin depender de pytest/node)."""

import re
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ai-service"))

from app.privacy import mask_pii_dict, mask_pii_text  # noqa: E402
from app.embeddings import cosine_similarity, embed_text  # noqa: E402


def test_chunk_math_500_to_800():
    # Verifica el algoritmo de ventana 650 / max 800 / overlap 90
    words = [f"w{i}" for i in range(1500)]
    target, overlap, maximum = 650, 90, 800
    windows = []
    start = 0
    while start < len(words):
        end = min(start + target, len(words))
        if end - start > maximum:
            end = start + maximum
        windows.append(words[start:end])
        if end >= len(words):
            break
        start = end - overlap
    assert [len(w) for w in windows] == [650, 650, 380], f"Longitudes inesperadas: {[len(w) for w in windows]}"
    assert windows[0][-90:] == windows[1][:90], "El solapamiento no coincide"
    print("OK test_chunk_math_500_to_800")


def test_embeddings_similarity():
    v1 = embed_text("plazo devolución audífonos electrodomésticos")
    v2 = embed_text("devolver audífonos y electrodomésticos pequeños")
    v3 = embed_text("criptomonedas bitcoin vuelos internacionales")
    assert len(v1) == 384
    assert cosine_similarity(v1, v2) > cosine_similarity(v1, v3)
    print("OK test_embeddings_similarity")


def test_pii_masking():
    raw = "Contacto: maria.lopez@brava.pe tel +51 987 654 321 DNI 44556677"
    masked = mask_pii_text(raw)
    assert "maria.lopez@brava.pe" not in masked
    assert "987 654 321" not in masked
    assert "44556677" not in masked
    d = mask_pii_dict({"correo": "juan@ejemplo.com", "telefono": "999888777", "codigo": "LYX-1001"})
    assert "juan@ejemplo.com" not in d["correo"]
    assert d["codigo"] == "LYX-1001"
    print("OK test_pii_masking")


def test_rls_and_tenant_isolation_sql():
    schema = (ROOT / "db/migrations/001_multitenant_schema.sql").read_text(encoding="utf-8")
    rls = (ROOT / "db/migrations/002_rls_policies.sql").read_text(encoding="utf-8")
    tables = re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", schema)
    assert len(tables) >= 12
    for t in tables:
        assert f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY" in rls, f"Falta RLS en {t}"
        if t != "tenants":
            block = schema.split(f"CREATE TABLE IF NOT EXISTS {t}")[1].split(");")[0]
            assert "tenant_id UUID NOT NULL" in block, f"Falta tenant_id en {t}"
    assert "app.has_tenant_access" in rls and "app.has_tenant_role" in rls
    print(f"OK test_rls_and_tenant_isolation_sql ({len(tables)} tablas protegidas)")


def test_no_secrets_committed():
    gitignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
    assert ".env" in gitignore and "service_role*" in gitignore
    env_example = (ROOT / ".env.example").read_text(encoding="utf-8")
    assert "SUPABASE_SERVICE_ROLE_KEY=\n" in env_example
    assert "LLM_API_KEY=\n" in env_example
    print("OK test_no_secrets_committed")


if __name__ == "__main__":
    test_chunk_math_500_to_800()
    test_embeddings_similarity()
    test_pii_masking()
    test_rls_and_tenant_isolation_sql()
    test_no_secrets_committed()
    print("TODAS LAS PRUEBAS STDLIB PASARON!")
