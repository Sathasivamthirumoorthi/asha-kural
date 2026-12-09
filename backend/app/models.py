"""Pydantic models. Values are validated again in validation.py against the template."""
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator


class Beneficiary(BaseModel):
    """A person the ASHA follows: a newborn's card (HBNC, Annexure 1a) or a pregnancy card (ANC)."""
    id: str  # UUID made on the phone
    program: Literal["hbnc_home_visit", "anc_home_visit"] = "hbnc_home_visit"
    village: str | None = None
    sub_center: str | None = None
    block: str | None = None
    mother_name: str
    father_name: str | None = None
    asha_name: str | None = None
    delivery_date: str | None = None  # ISO date; needed for HBNC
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
    # Pregnancy (ANC) card
    husband_name: str | None = None
    age_years: int | None = Field(default=None, ge=14, le=50)
    lmp_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # first day of last period; needed for ANC
    edd: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    gravida: Literal["g1", "g2", "g3plus"] | None = None
    past_problem: bool | None = None
    rch_id: str | None = None  # synthetic only

    @model_validator(mode="after")
    def _dates_for_program(self):
        if self.program == "hbnc_home_visit" and not self.delivery_date:
            raise ValueError("delivery_date is needed for a newborn card")
        if self.program == "anc_home_visit" and not self.lmp_date:
            raise ValueError("lmp_date is needed for a pregnancy card")
        return self


class ExtractRequest(BaseModel):
    section: str
    template_id: str = "hbnc_home_visit"
    transcript: str
    today: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # the phone's date: "yesterday" etc. (card only)


class ExtractResponse(BaseModel):
    values: dict[str, Any]
    snippets: dict[str, str]
    needs_review: list[str] = []
    engine: str
    model: str | None = None


class VisitProof(BaseModel):
    """Proof of visit: when it was confirmed and where the phone was (no place if GPS was off or slow)."""
    at: str
    place: Literal["gps", "denied", "timeout", "unavailable"]
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: int | None = Field(default=None, ge=0, le=100000)

    @model_validator(mode="after")
    def _coords_with_gps(self):
        if self.place == "gps" and (self.lat is None or self.lon is None):
            raise ValueError("a GPS place needs lat and lon")
        return self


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
    proof: VisitProof | None = None  # older phones send none
