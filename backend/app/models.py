"""Pydantic models. Values are validated again in validation.py against the template."""
from typing import Any, Literal

from pydantic import BaseModel, Field


class Beneficiary(BaseModel):
    id: str  # UUID made on the phone
    village: str | None = None
    sub_center: str | None = None
    block: str | None = None
    mother_name: str
    father_name: str | None = None
    asha_name: str | None = None
    delivery_date: str  # ISO date
    delivery_place: Literal["public", "private", "home"] | None = None
    delivery_mode: Literal["normal", "assisted", "c_section"] | None = None
    baby_sex: Literal["male", "female"] | None = None
    still_birth: bool | None = None
    breastfeeding_started: Literal["lt_1h", "1_4h", "4_24h", "gt_24h"] | None = None
    discharge_date_mother: str | None = None
    discharge_date_baby: str | None = None
    birth_weight_g: int | None = Field(default=None, ge=300, le=7000)
    birth_registration: bool | None = None
    mcts_id: str | None = None  # synthetic only
    created_at: str | None = None
    updated_at: str | None = None  # set by "Edit card"; a newer one replaces the stored card


class ExtractRequest(BaseModel):
    section: str
    transcript: str
    today: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # the phone's date: "yesterday" etc. (card only)


class ExtractResponse(BaseModel):
    values: dict[str, Any]
    snippets: dict[str, str]
    needs_review: list[str] = []
    engine: str
    model: str | None = None


class Visit(BaseModel):
    idempotency_key: str  # UUID, also the visit id
    beneficiary_id: str
    template_id: str
    template_version: int
    visit_day: int
    visit_date: str
    values: dict[str, Any]
    field_status: dict[str, str] = {}
    danger_matches: list[Any] = []  # [{id, kind, page, text}]
    danger_not_checked: list[str] = []
    counselling_given: list[str] = []
    confirmed_at: str
    worker_name: str | None = None
    capture: dict[str, Any] = {}
    snippets: dict[str, Any] = {}
    corrects: str | None = None  # id of the visit this one corrects (same day)
