"""LLM adapter: Ollama (local) or any OpenAI-compatible endpoint (Groq, Sarvam, OpenAI, ...).

Chosen by env vars only (see .env.example), so switching provider is a config change.
"""
import time

import httpx

from .config import get_settings


def _headers() -> dict:
    s = get_settings()
    return {"Authorization": f"Bearer {s.llm_api_key}"} if s.llm_api_key else {}


_ping_cache: dict = {"at": 0.0, "url": None, "ok": False}
PING_CACHE_SECONDS = 60


async def ping() -> bool:
    """True if the LLM endpoint answers. Cached for a minute: the host's health checks call this often."""
    s = get_settings()
    url = f"{s.llm_base_url}/api/tags" if s.llm_provider == "ollama" else f"{s.llm_base_url}/models"
    now = time.monotonic()
    if _ping_cache["url"] == url and now - _ping_cache["at"] < PING_CACHE_SECONDS:
        return _ping_cache["ok"]
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(url, headers=_headers())
            ok = r.status_code == 200
    except httpx.HTTPError:
        ok = False
    _ping_cache.update(at=now, url=url, ok=ok)
    return ok


def strict_schema(schema: dict) -> dict:
    """Strict JSON schema (Groq / OpenAI): every object closed, every property required."""
    if not isinstance(schema, dict):
        return schema
    out = {k: strict_schema(v) if isinstance(v, dict) else v for k, v in schema.items()}
    if out.get("type") == "object" and "properties" in out:
        out["properties"] = {k: strict_schema(v) for k, v in out["properties"].items()}
        out["required"] = list(out["properties"])
        out["additionalProperties"] = False
    return out


def openai_payload(system: str, user: str, schema: dict) -> dict:
    s = get_settings()
    payload: dict = {
        "model": s.llm_model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "section", "schema": strict_schema(schema) if s.llm_json_strict else schema, "strict": s.llm_json_strict},
        },
        "temperature": 0,
    }
    if s.llm_reasoning_effort:
        payload["reasoning_effort"] = None if s.llm_reasoning_effort == "null" else s.llm_reasoning_effort
    return payload


async def chat_json(system: str, user: str, schema: dict) -> str:
    """Return the raw JSON string from the model."""
    s = get_settings()
    async with httpx.AsyncClient(timeout=s.llm_timeout_seconds) as client:
        if s.llm_provider == "ollama":
            r = await client.post(
                f"{s.llm_base_url}/api/chat",
                json={
                    "model": s.llm_model,
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                    "format": schema,
                    "stream": False,
                    "think": False,
                    "options": {"temperature": 0},
                },
            )
            r.raise_for_status()
            return r.json()["message"]["content"]
        r = await client.post(f"{s.llm_base_url}/chat/completions", headers=_headers(), json=openai_payload(system, user, schema))
        r.raise_for_status()
        return r.json()["choices"][0]["message"]["content"] or "{}"
