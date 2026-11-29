"""Loads the HBNC template JSON (single source of truth, shared with the browser)."""
import json
from functools import lru_cache

from .config import get_settings

TEMPLATE_FILE = "assets/hbnc_home_visit.v1.json"


@lru_cache
def load_template() -> dict:
    path = get_settings().frontend_dir / TEMPLATE_FILE
    return json.loads(path.read_text(encoding="utf-8"))


def section_fields(section_id: str) -> list[dict]:
    for section in load_template()["sections"]:
        if section["id"] == section_id:
            return section["fields"]
    raise KeyError(section_id)


def card_fields() -> list[dict]:
    """Voice fields of the new-birth card (Annexure 1a): the template's `card_voice`, section id "card"."""
    return load_template()["card_voice"]["fields"]


def all_fields() -> dict[str, dict]:
    return {f["key"]: f for s in load_template()["sections"] for f in s["fields"]}
