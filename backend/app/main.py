"""ASHA Saathi API + static frontend.

Working: /api/health, /api/extract, /api/transcribe (Phase 2). Other routes are stubs that return 501
and name the phase that builds them (see docs/PLAN.md section 12).
"""
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.staticfiles import StaticFiles

from . import extraction, llm, stt
from .config import get_settings
from .db import init_db
from .models import Beneficiary, ExtractRequest, ExtractResponse
from .template import load_template


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    load_template()  # fail fast if the template is missing or broken
    yield


app = FastAPI(title="ASHA Saathi", version="0.1.0", lifespan=lifespan)


def not_yet(phase: int):
    raise HTTPException(status_code=501, detail=f"Not implemented yet (Phase {phase})")


def require_pin(x_anm_pin: str | None) -> None:
    pin = get_settings().demo_anm_pin
    if not pin or x_anm_pin != pin:
        raise HTTPException(status_code=401, detail="ANM PIN required")


@app.get("/api/health")
async def health():
    s = get_settings()
    t = load_template()
    return {
        "status": "ok",
        "template": f"{t['template_id']}.v{t['version']}",
        "llm": {"provider": s.llm_provider, "model": s.llm_model, "reachable": await llm.ping()},
        # The phone records audio for the server only when this is enabled; else it uses its own speech.
        "stt": {"provider": s.stt_provider if stt.enabled() else "browser", "model": stt.model_name() if stt.enabled() else None, "language": s.stt_language, "max_seconds": s.stt_max_seconds},
        "emergency_number": s.emergency_number,
    }


@app.get("/api/beneficiaries")
async def list_beneficiaries():
    not_yet(5)


@app.post("/api/beneficiaries")
async def create_beneficiary(b: Beneficiary):
    not_yet(5)


_hits: dict[str, deque] = defaultdict(deque)


def rate_limit(request: Request) -> None:
    """Simple per-IP limit for the LLM route (in memory; one server process)."""
    limit = get_settings().rate_limit_per_min
    ip = request.client.host if request.client else "?"
    now = time.monotonic()
    q = _hits[ip]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests")
    q.append(now)


@app.post("/api/extract", response_model=ExtractResponse)
async def extract(req: ExtractRequest, request: Request):
    if len(req.transcript) > get_settings().max_transcript_chars:
        raise HTTPException(status_code=413, detail="Transcript too long")
    try:
        extraction.extractable_fields(req.section)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown section {req.section}") from None
    rate_limit(request)
    try:
        return await extraction.extract(req.section, req.transcript)
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 429:  # provider quota (Groq free tier: 8K tokens/min)
            raise HTTPException(status_code=429, detail="LLM rate limit, try again shortly") from None
        raise HTTPException(status_code=503, detail=f"LLM unavailable: HTTP {e.response.status_code}") from None
    except (httpx.HTTPError, KeyError, ValueError) as e:
        # The phone falls back to its rule parser.
        raise HTTPException(status_code=503, detail=f"LLM unavailable: {type(e).__name__}") from None


@app.post("/api/transcribe")
async def transcribe(request: Request, file: UploadFile = File(...)):
    """Audio clip (one section) -> text, via the configured provider. The key never leaves the server."""
    if not stt.enabled():
        raise HTTPException(status_code=404, detail="Server speech-to-text is off (STT_PROVIDER=browser)")
    audio = await file.read(get_settings().max_upload_mb * 1024 * 1024 + 1)
    if len(audio) > get_settings().max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Audio too large")
    if not audio:
        raise HTTPException(status_code=400, detail="Empty audio")
    rate_limit(request)
    try:
        text = await stt.transcribe(audio, file.filename or "clip.webm", file.content_type or "audio/webm")
    except (httpx.HTTPError, stt.SttError, ValueError) as e:
        raise HTTPException(status_code=503, detail=f"Speech-to-text unavailable: {type(e).__name__}") from None
    return {"text": text, "provider": get_settings().stt_provider, "model": stt.model_name()}


@app.post("/api/visits")
async def upload_visit():
    not_yet(5)


@app.get("/api/visits")
async def list_visits(x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    not_yet(5)


@app.get("/api/visits/{visit_id}/pdf")
async def visit_pdf(visit_id: str, x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    not_yet(5)


@app.post("/api/visits/{visit_id}/verify")
async def verify_visit(visit_id: str, x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    not_yet(5)


@app.middleware("http")
async def revalidate_static(request: Request, call_next):
    """App files must never be served stale after a deploy: browsers revalidate (cheap, ETag)."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


# Static PWA last, so /api/* wins. html=True serves index.html at "/".
app.mount("/", StaticFiles(directory=get_settings().frontend_dir, html=True), name="frontend")
