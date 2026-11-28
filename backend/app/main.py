"""ASHA Saathi API + static frontend.

Phase 0 scaffold: /api/health works; other routes are stubs that return 501
and name the phase that builds them (see docs/PLAN.md section 12).
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles

from . import llm
from .config import get_settings
from .db import init_db
from .models import Beneficiary, ExtractRequest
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
        "emergency_number": s.emergency_number,
    }


@app.get("/api/beneficiaries")
async def list_beneficiaries():
    not_yet(5)


@app.post("/api/beneficiaries")
async def create_beneficiary(b: Beneficiary):
    not_yet(5)


@app.post("/api/extract")
async def extract(req: ExtractRequest):
    if len(req.transcript) > get_settings().max_transcript_chars:
        raise HTTPException(status_code=413, detail="Transcript too long")
    not_yet(2)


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


# Static PWA last, so /api/* wins. html=True serves index.html at "/".
app.mount("/", StaticFiles(directory=get_settings().frontend_dir, html=True), name="frontend")
