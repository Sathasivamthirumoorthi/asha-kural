"""Loads the form templates (single source of truth, shared with the browser).

One JSON file per form. Visits name their template (`template_id`); the default is HBNC.
"""
import json
from functools import lru_cache

from .config import get_settings

DEFAULT_TEMPLATE = "hbnc_home_visit"
TEMPLATE_FILES = {
    "hbnc_home_visit": "assets/hbnc_home_visit.v1.json",
    "anc_home_visit": "assets/anc_home_visit.v1.json",
}


@lru_cache
def load_template(template_id: str = DEFAULT_TEMPLATE) -> dict:
    """KeyError for an unknown template id."""
    path = get_settings().frontend_dir / TEMPLATE_FILES[template_id]
    return json.loads(path.read_text(encoding="utf-8"))


def section_fields(section_id: str, template_id: str = DEFAULT_TEMPLATE) -> list[dict]:
    for section in load_template(template_id)["sections"]:
        if section["id"] == section_id:
            return section["fields"]
    raise KeyError(section_id)


def card_fields(template_id: str = DEFAULT_TEMPLATE) -> list[dict]:
    """Voice fields of the new card (HBNC: Annexure 1a; ANC: pregnancy card): the template's `card_voice`."""
    return load_template(template_id)["card_voice"]["fields"]


def all_fields(template_id: str = DEFAULT_TEMPLATE) -> dict[str, dict]:
    return {f["key"]: f for s in load_template(template_id)["sections"] for f in s["fields"]}
