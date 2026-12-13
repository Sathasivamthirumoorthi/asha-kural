"""Settings from environment variables. Never put secrets in the repo."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM (transcript -> form values)
    llm_provider: str = "ollama"  # ollama | openai_compatible (Groq, Sarvam, OpenAI, ...)
    llm_base_url: str = "http://localhost:11434"
    llm_model: str = "qwen3:1.7b"
    llm_timeout_seconds: float = 15
    llm_api_key: str = ""
    # openai_compatible only. "" = do not send; "null" = send null (Sarvam: reasoning off); else e.g. "low"
    llm_reasoning_effort: str = ""
    llm_json_strict: bool = True  # response_format json_schema with strict: true

    # Speech-to-text on the server. "browser" = the phone's own Web Speech, nothing on the server.
    stt_provider: str = "browser"  # browser | groq | sarvam
    stt_api_key: str = ""
    stt_model: str = ""  # default per provider: groq whisper-large-v3, sarvam saaras:v4
    stt_language: str = "ta-IN"  # "auto" = let the provider detect (better for English / code-mixed speech)
    stt_timeout_seconds: float = 30
    stt_max_seconds: int = 60  # the phone stops recording here (Groq: 60 s; Sarvam is capped at 28, its REST limit is 30 s)

    # Demo logins (synthetic accounts, see auth.py). Empty = those accounts cannot log in.
    demo_anm_pin: str = ""
    demo_asha_pin: str = "1111"
    # Visit Feed (feed.py): key of the demo consumer (PHC Register). Empty = feed off.
    demo_consumer_key: str = ""
    # Signs login tokens. Empty = a random secret kept in the database.
    auth_secret: str = ""
    max_transcript_chars: int = 2000
    max_upload_mb: int = 5
    rate_limit_per_min: int = 30
    data_dir: Path = Path("./data")
    # Postgres connection string (Render sets this from its database). Empty = SQLite in DATA_DIR.
    database_url: str = ""
    emergency_number: str = "108"

    # Where the built frontend lives (inside the image: /app/frontend)
    frontend_dir: Path = Path(__file__).resolve().parents[2] / "frontend"


@lru_cache
def get_settings() -> Settings:
    return Settings()
