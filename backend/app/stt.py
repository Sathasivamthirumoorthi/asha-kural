"""Server-side speech-to-text: Groq Whisper (free tier, for building) or Sarvam Saaras (Indic).

The phone records a short clip (one section, < 30 s) and posts it to /api/transcribe. The API key
stays on the server. Switching provider is a config change: STT_PROVIDER, STT_API_KEY, STT_MODEL.
"""
import httpx

from .config import get_settings

DEFAULT_MODELS = {"groq": "whisper-large-v3", "sarvam": "saaras:v4"}
GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
SARVAM_URL = "https://api.sarvam.ai/speech-to-text"


class SttError(Exception):
    pass


def enabled() -> bool:
    s = get_settings()
    return s.stt_provider in DEFAULT_MODELS and bool(s.stt_api_key)


SARVAM_MAX_SECONDS = 28  # Sarvam's REST endpoint takes at most 30 s of audio


def max_seconds() -> int:
    """How long the phone may record one clip for this provider."""
    s = get_settings()
    return min(s.stt_max_seconds, SARVAM_MAX_SECONDS) if s.stt_provider == "sarvam" else s.stt_max_seconds


def model_name() -> str:
    s = get_settings()
    return s.stt_model or DEFAULT_MODELS.get(s.stt_provider, "")


# Languages the phone may ask for (the app language). Anything else falls back to the setting.
LANGUAGES = {"ta-IN", "en-IN", "hi-IN"}


async def transcribe(audio: bytes, filename: str, content_type: str, language: str | None = None) -> str:
    """language: the app language of this clip ("en-IN" when the worker chose English), else STT_LANGUAGE."""
    s = get_settings()
    if not enabled():
        raise SttError("server speech-to-text is not configured")
    lang = language if language in LANGUAGES else s.stt_language
    files = {"file": (filename, audio, content_type or "application/octet-stream")}
    async with httpx.AsyncClient(timeout=s.stt_timeout_seconds) as client:
        auto = lang in ("", "auto")
        if s.stt_provider == "groq":
            data = {"model": model_name(), "response_format": "json", "temperature": "0"}
            if not auto:
                data["language"] = lang.split("-")[0]  # Whisper wants ISO-639-1 ("ta")
            r = await client.post(GROQ_URL, headers={"Authorization": f"Bearer {s.stt_api_key}"}, files=files, data=data)
            r.raise_for_status()
            return (r.json().get("text") or "").strip()
        # Sarvam: "transcribe" mode normalises spoken numbers to digits.
        r = await client.post(
            SARVAM_URL,
            headers={"api-subscription-key": s.stt_api_key},
            files=files,
            data={"model": model_name(), "mode": "transcribe", **({} if auto else {"language_code": lang})},
        )
        r.raise_for_status()
        body = r.json()
        return (body.get("transcript") or body.get("text") or "").strip()
