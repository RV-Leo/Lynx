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
    llm_provider: str = "demo"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"
    ollama_base_url: str = "http://localhost:11434"
    rag_min_score: float = 0.30
    rag_top_k: int = 5
    data_dir: str = str(Path(__file__).resolve().parents[2] / "data")
    uploads_dir: str = str(Path(__file__).resolve().parents[2] / "uploads")


settings = Settings()
