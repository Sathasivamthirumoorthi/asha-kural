"""Provider switching: Groq / Sarvam via config only. No real network calls."""
import httpx
import pytest

from app import llm, stt
from app.config import get_settings


@pytest.fixture
def env(monkeypatch):
    def set_env(**kw):
        for k, v in kw.items():
            monkeypatch.setenv(k.upper(), v)
        get_settings.cache_clear()

    yield set_env
    get_settings.cache_clear()


def test_strict_schema_closes_objects():
    schema = {"type": "object", "properties": {"a": {"type": "object", "properties": {"value": {"type": ["number", "null"]}, "snippet": {"type": ["string", "null"]}}}}}
    out = llm.strict_schema(schema)
    assert out["additionalProperties"] is False
    assert out["required"] == ["a"]
    assert out["properties"]["a"]["additionalProperties"] is False
    assert out["properties"]["a"]["required"] == ["value", "snippet"]


def test_openai_payload_groq_and_sarvam(env):
    env(llm_provider="openai_compatible", llm_model="openai/gpt-oss-120b", llm_reasoning_effort="low")
    p = llm.openai_payload("sys", "user", {"type": "object", "properties": {}})
    assert p["model"] == "openai/gpt-oss-120b"
    assert p["reasoning_effort"] == "low"
    assert p["response_format"]["json_schema"]["strict"] is True
    env(llm_model="sarvam-105b", llm_reasoning_effort="null")
    p = llm.openai_payload("sys", "user", {"type": "object", "properties": {}})
    assert p["reasoning_effort"] is None
    env(llm_reasoning_effort="")
    assert "reasoning_effort" not in llm.openai_payload("s", "u", {"type": "object", "properties": {}})


def test_transcribe_off_by_default(client):
    assert client.get("/api/health").json()["stt"]["provider"] == "browser"
    r = client.post("/api/transcribe", files={"file": ("a.webm", b"x", "audio/webm")})
    assert r.status_code == 404


@pytest.mark.parametrize("provider,model,url_part,field", [("groq", "whisper-large-v3", "groq.com", "text"), ("sarvam", "saaras:v4", "sarvam.ai", "transcript")])
def test_transcribe_providers(client, env, monkeypatch, provider, model, url_part, field):
    env(stt_provider=provider, stt_api_key="test-key")
    seen = {}

    async def fake_post(self, url, headers=None, files=None, data=None):
        seen.update(url=url, headers=headers, data=data)
        return httpx.Response(200, json={field: " எடை 2.5 கிலோ "}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    health = client.get("/api/health").json()["stt"]
    assert health["provider"] == provider and health["model"] == model
    r = client.post("/api/transcribe", files={"file": ("clip.webm", b"audio-bytes", "audio/webm")})
    assert r.status_code == 200
    assert r.json()["text"] == "எடை 2.5 கிலோ"
    assert url_part in seen["url"]
    assert "test-key" in str(seen["headers"])
    if provider == "groq":
        assert seen["data"]["language"] == "ta"
    else:
        assert seen["data"]["language_code"] == "ta-IN" and seen["data"]["mode"] == "transcribe"


def test_transcribe_auto_language(client, env, monkeypatch):
    env(stt_provider="groq", stt_api_key="k", stt_language="auto")
    seen = {}

    async def fake_post(self, url, headers=None, files=None, data=None):
        seen.update(data=data)
        return httpx.Response(200, json={"text": "ok"}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    assert client.post("/api/transcribe", files={"file": ("a.webm", b"x", "audio/webm")}).status_code == 200
    assert "language" not in seen["data"]


def test_transcribe_uses_the_app_language(client, env, monkeypatch):
    """English mode on the phone: the clip is transcribed as English, not forced to Tamil."""
    env(stt_provider="groq", stt_api_key="k", stt_language="ta-IN")
    seen = {}

    async def fake_post(self, url, headers=None, files=None, data=None):
        seen.update(data=data)
        return httpx.Response(200, json={"text": "ok"}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    files = {"file": ("a.webm", b"x", "audio/webm")}
    assert client.post("/api/transcribe", files=files, data={"language": "en-IN"}).status_code == 200
    assert seen["data"]["language"] == "en"
    assert client.post("/api/transcribe", files=files).status_code == 200
    assert seen["data"]["language"] == "ta"  # no language sent: the server setting
    assert client.post("/api/transcribe", files=files, data={"language": "xx-YY"}).status_code == 200
    assert seen["data"]["language"] == "ta"  # unknown language: ignored


def test_transcribe_errors(client, env, monkeypatch):
    env(stt_provider="groq", stt_api_key="k", max_upload_mb="1")
    assert client.post("/api/transcribe", files={"file": ("a.webm", b"", "audio/webm")}).status_code == 400
    assert client.post("/api/transcribe", files={"file": ("a.webm", b"x" * (1024 * 1024 + 10), "audio/webm")}).status_code == 413

    async def down(self, *a, **k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx.AsyncClient, "post", down)
    assert client.post("/api/transcribe", files={"file": ("a.webm", b"x", "audio/webm")}).status_code == 503
    assert stt.enabled()


def test_recording_limit_60s_for_groq_capped_for_sarvam(env):
    env(stt_provider="groq", stt_api_key="k")
    assert stt.max_seconds() == 60
    env(stt_provider="sarvam", stt_api_key="k")
    assert stt.max_seconds() == 28  # Sarvam's REST limit is 30 s
