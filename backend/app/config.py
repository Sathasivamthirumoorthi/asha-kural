"""Settings from environment variables. Never put secrets in the repo."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    llm_provider: str = "ollama"  # ollama | openai_compatible
    llm_base_url: str = "http://localhost:11434"
    llm_model: str = "qwen3:1.7b"
    llm_timeout_seconds: float = 15
    llm_api_key: str = ""

    demo_anm_pin: str = ""
    max_transcript_chars: int = 2000
    max_upload_mb: int = 5
    rate_limit_per_min: int = 30
    data_dir: Path = Path("./data")
    emergency_number: str = "108"

    # Where the built frontend lives (inside the image: /app/frontend)
    frontend_dir: Path = Path(__file__).resolve().parents[2] / "frontend"


@lru_cache
def get_settings() -> Settings:
    return Settings()
