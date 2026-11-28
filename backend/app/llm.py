"""LLM adapter: Ollama (default) or any OpenAI-compatible endpoint, chosen by env vars."""
import httpx

from .config import get_settings


async def ping() -> bool:
    """True if the LLM endpoint answers."""
    s = get_settings()
    url = f"{s.llm_base_url}/api/tags" if s.llm_provider == "ollama" else f"{s.llm_base_url}/models"
    headers = {"Authorization": f"Bearer {s.llm_api_key}"} if s.llm_api_key else {}
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(url, headers=headers)
            return r.status_code == 200
    except httpx.HTTPError:
        return False


async def chat_json(system: str, user: str, schema: dict) -> str:
    """Return the raw JSON string from the model. Phase 2 fills in the details."""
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
        r = await client.post(
            f"{s.llm_base_url}/chat/completions",
            headers={"Authorization": f"Bearer {s.llm_api_key}"},
            json={
                "model": s.llm_model,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                "response_format": {"type": "json_schema", "json_schema": {"name": "section", "schema": schema}},
                "temperature": 0,
            },
        )
        r.raise_for_status()
        return r.json()["choices"][0]["message"]["content"]
