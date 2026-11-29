"""ASHA Saathi API + static frontend.

Routes: health, extract (LLM), transcribe (speech-to-text), and sync: beneficiaries and visits
(idempotent, client UUIDs), plus the ANM view (PIN): visit list, PDFs, verify. See docs/PLAN.md section 11.
"""
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

import json

import httpx
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.staticfiles import StaticFiles

from . import extraction, llm, records, stt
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


_pin_fails: deque = deque()
PIN_FAILS_PER_MIN = 10


def require_pin(x_anm_pin: str | None) -> None:
    """A 4-digit PIN is guessable: after 10 wrong tries in a minute, every PIN try waits (429)."""
    pin = get_settings().demo_anm_pin
    now = time.monotonic()
    while _pin_fails and now - _pin_fails[0] > 60:
        _pin_fails.popleft()
    if len(_pin_fails) >= PIN_FAILS_PER_MIN:
        raise HTTPException(status_code=429, detail="Too many wrong PINs, wait a minute")
    if not pin or not x_anm_pin or not secrets.compare_digest(x_anm_pin, pin):
        _pin_fails.append(now)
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


def sync_error(e: records.SyncError):
    return HTTPException(status_code=e.status, detail=e.detail)


@app.get("/api/beneficiaries")
async def list_beneficiaries(x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    return records.list_beneficiaries()


@app.post("/api/beneficiaries")
async def create_beneficiary(b: Beneficiary, request: Request, response: Response):
    """Idempotent: the phone's UUID is the key. Same id again returns the stored record (200)."""
    rate_limit(request, "sync", SYNC_PER_MIN)
    record, created = records.upsert_beneficiary(b)
    response.status_code = 201 if created else 200
    return {"created": created, "beneficiary": record}


_hits: dict[str, deque] = defaultdict(deque)
SYNC_PER_MIN = 120  # a phone with a week of offline visits syncs ~30 records at once


def rate_limit(request: Request, bucket: str = "ai", per_min: int | None = None) -> None:
    """Simple per-IP limit (in memory; one server process). Behind Render's proxy the client IP
    comes from X-Forwarded-For (uvicorn --proxy-headers)."""
    limit = per_min or get_settings().rate_limit_per_min
    ip = request.client.host if request.client else "?"
    now = time.monotonic()
    q = _hits[f"{bucket}:{ip}"]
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
        return await extraction.extract(req.section, req.transcript, req.today)
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 429:  # provider quota (Groq free tier: 8K tokens/min)
            raise HTTPException(status_code=429, detail="LLM rate limit, try again shortly") from None
        raise HTTPException(status_code=503, detail=f"LLM unavailable: HTTP {e.response.status_code}") from None
    except (httpx.HTTPError, KeyError, ValueError) as e:
        # The phone falls back to its rule parser.
        raise HTTPException(status_code=503, detail=f"LLM unavailable: {type(e).__name__}") from None


@app.post("/api/transcribe")
async def transcribe(request: Request, file: UploadFile = File(...), language: str | None = Form(default=None)):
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
        text = await stt.transcribe(audio, file.filename or "clip.webm", file.content_type or "audio/webm", language)
    except (httpx.HTTPError, stt.SttError, ValueError) as e:
        raise HTTPException(status_code=503, detail=f"Speech-to-text unavailable: {type(e).__name__}") from None
    return {"text": text, "provider": get_settings().stt_provider, "model": stt.model_name()}


@app.post("/api/visits")
async def upload_visit(request: Request, response: Response, visit: str = Form(...), pdf: UploadFile | None = File(default=None)):
    """Multipart: `visit` (JSON) + optional `pdf`. Idempotent on idempotency_key: no duplicates."""
    rate_limit(request, "sync", SYNC_PER_MIN)
    try:
        raw = json.loads(visit)
    except json.JSONDecodeError:
        raise HTTPException(status_code=422, detail="visit must be JSON") from None
    limit = get_settings().max_upload_mb * 1024 * 1024
    pdf_bytes = await pdf.read(limit + 1) if pdf else None
    if pdf_bytes and len(pdf_bytes) > limit:
        raise HTTPException(status_code=413, detail="PDF too large")
    if pdf_bytes and not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=422, detail="Not a PDF")
    try:
        record, created = records.save_visit(raw, pdf_bytes)
    except records.SyncError as e:
        raise sync_error(e) from None
    response.status_code = 201 if created else 200
    return {"created": created, "visit": record}


@app.get("/api/visits")
async def list_visits(x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    return records.list_visits()


@app.get("/api/visits/{visit_id}/pdf")
async def visit_pdf(visit_id: str, x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    try:
        data = records.pdf_bytes(visit_id)
    except records.SyncError as e:
        raise sync_error(e) from None
    return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="HBNC_visit_{visit_id[:8]}_SYNTHETIC.pdf"'})


@app.post("/api/visits/{visit_id}/verify")
async def verify_visit(visit_id: str, body: dict | None = None, x_anm_pin: str | None = Header(default=None)):
    require_pin(x_anm_pin)
    try:
        return records.verify(visit_id, str((body or {}).get("verified_by") or "ANM"))
    except records.SyncError as e:
        raise sync_error(e) from None


@app.post("/api/demo/reset")
async def demo_reset(x_anm_pin: str | None = Header(default=None)):
    """Delete all synced data (synthetic demo data only). PIN required."""
    require_pin(x_anm_pin)
    records.reset_all()
    return {"status": "reset"}


@app.middleware("http")
async def revalidate_static(request: Request, call_next):
    """App files must never be served stale after a deploy: browsers revalidate (cheap, ETag)."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-cache")
        # Cross-origin isolation: lets offline voice (ONNX Runtime WASM) use several CPU cores
        # (SharedArrayBuffer). "credentialless" still allows the model download from huggingface.co.
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault("Cross-Origin-Embedder-Policy", "credentialless")
    return response


# Static PWA last, so /api/* wins. html=True serves index.html at "/".
app.mount("/", StaticFiles(directory=get_settings().frontend_dir, html=True), name="frontend")
