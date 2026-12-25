from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración del servicio de IA de Lynx."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql://lynx_user:lynx_demo_password@localhost:5432/lynx_db"
    default_tenant_id: str = "00000000-0000-4000-8000-000000000001"

    # Supabase Storage (opcional: si no hay clave usa respaldo local en uploads_dir)
    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_storage_bucket: str = "lynx-documents"

    # Proveedor LLM configurable
    llm_provider: str = "demo"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"
    ollama_base_url: str = "http://localhost:11434"

    # Proveedor de Embeddings configurable
    embedding_provider: str = "local"
    embedding_model: str = "local-hash-384"
    embedding_api_key: str = ""

    # Parámetros RAG y archivos
    rag_min_score: float = 0.30
    rag_top_k: int = 5
    max_pdf_bytes: int = 10 * 1024 * 1024
    data_dir: str = str(Path(__file__).resolve().parents[2] / "data")
    uploads_dir: str = str(Path(__file__).resolve().parents[2] / "uploads")


settings = Settings()
