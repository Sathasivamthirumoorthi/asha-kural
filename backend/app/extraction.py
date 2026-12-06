"""Transcript -> section values via the LLM, then plain-code checks.

The LLM gets only the section's fields (never worker_only or auto ones) and must return, per key,
{value, snippet}. Afterwards plain code: drop unknown keys, validate type and range, and check
that each snippet really is in the transcript (else the key goes to needs_review).
"""
import json
import re
import unicodedata

from . import llm
from .config import get_settings
from .models import ExtractResponse
from .template import DEFAULT_TEMPLATE, card_fields, load_template
from .validation import validate_value

SYSTEM_PROMPT = """You fill one section of a newborn home-visit form from what an ASHA health worker said.
The speech is usually Tamil (sometimes English or mixed) and comes from speech-to-text, so there is no punctuation.

Rules:
- Return JSON with exactly the given keys. Each key has {"value": ..., "snippet": ...}.
- Fill a value ONLY when the transcript says it. Otherwise value = null and snippet = null.
- Never guess, infer, diagnose or recommend. Do not fill a field from general knowledge.
- yes_no fields: "yes", "no", or "unknown" (the worker said she does not know: தெரியாது / தெரியல). Read each question carefully: for "Feeding less / stopped", a baby feeding well means "no".
- Numbers: write the number as digits. Tamil number words: ரெண்டு=2, மூணு=3, நாலு=4, அஞ்சு=5, இரண்டரை=2.5, புள்ளி=decimal point, தொண்ணூற்றெட்டு=98.
- If the speaker corrects herself, use the last value.
- snippet: copy the exact words from the transcript that gave the value."""

CARD_PROMPT = """You fill the Mother-Newborn Home Visit Card (Annexure 1a) for a new birth from what an ASHA health worker said.
The speech is usually Tamil (sometimes English or mixed) and comes from speech-to-text, so there is no punctuation.

Rules:
- Return JSON with exactly the given keys. Each key has {"value": ..., "snippet": ...}.
- Fill a value ONLY when the transcript says it. Otherwise value = null and snippet = null. Never guess.
- Names and village: write them as spoken, in the same script as the transcript, without words like "name is".
- Dates: YYYY-MM-DD. Work out "today", "yesterday", "2 days ago" or "27th" from today's date given below. A delivery date is never after today.
- choice fields: one of the listed values, or null.
- yes_no fields: "yes", "no", or "unknown" (she said she does not know).
- birth_weight_g: grams as a whole number (2.5 kg = 2500).
- Discharge dates only when the hospital discharge is mentioned; mother and baby separately only as said.
- snippet: copy the exact words from the transcript that gave the value."""


def _type_schema(field: dict) -> dict:
    t = field["type"]
    if t == "yes_no":
        return {"type": ["string", "null"], "enum": ["yes", "no", "unknown", None]}
    if t == "integer":
        return {"type": ["integer", "null"]}
    if t == "number":
        return {"type": ["number", "null"]}
    if t == "choice":
        return {"type": ["string", "null"], "enum": [o["value"] for o in field["options"]] + [None]}
    return {"type": ["string", "null"]}


def extractable_fields(section_id: str, template_id: str = DEFAULT_TEMPLATE) -> list[dict]:
    if section_id == "card":
        return card_fields(template_id)
    for section in load_template(template_id)["sections"]:
        if section["id"] == section_id:
            return [f for f in section["fields"] if not f.get("worker_only") and not f.get("auto")]
    raise KeyError(section_id)


def build_schema(fields: list[dict]) -> dict:
    props = {
        f["key"]: {
            "type": "object",
            "properties": {"value": _type_schema(f), "snippet": {"type": ["string", "null"]}},
            "required": ["value", "snippet"],
        }
        for f in fields
    }
    return {"type": "object", "properties": props, "required": list(props)}


def build_user_prompt(fields: list[dict], transcript: str, today: str | None = None) -> str:
    lines = []
    for f in fields:
        unit = f" in {f['unit']}" if f.get("unit") else ""
        choices = f"; one of: {'; '.join(o['value'] + ' = ' + (o.get('en') or o.get('label_en', '')) for o in f['options'])}" if f["type"] == "choice" else ""
        lines.append(f"- {f['key']} ({f['type']}{unit}{choices}): {f['label_en']} / {f['label_ta']}")
    day = f"Today is {today}.\n\n" if today else ""
    return day + "Fields:\n" + "\n".join(lines) + f"\n\nTranscript:\n<<<{transcript}>>>"


def _squash(s: str) -> str:
    s = unicodedata.normalize("NFC", s).lower()
    return re.sub(r"[\s​-‍.,;!?]+", "", s)


def post_check(raw: dict, fields: list[dict], transcript: str) -> tuple[dict, dict, list[str]]:
    """Plain-code checks on the model output. Returns (values, snippets, needs_review)."""
    values: dict = {f["key"]: None for f in fields}
    snippets: dict = {}
    needs_review: list[str] = []
    by_key = {f["key"]: f for f in fields}
    haystack = _squash(transcript)
    for key, item in (raw or {}).items():
        field = by_key.get(key)
        if field is None or not isinstance(item, dict):
            continue  # unknown keys (incl. worker_only) are dropped
        value = item.get("value")
        if value is None or value == "":
            continue
        if field["type"] == "integer" and isinstance(value, float) and value.is_integer():
            value = int(value)
        if validate_value(field, value) is not None:
            needs_review.append(key)
            continue
        snippet = item.get("snippet")
        values[key] = value
        if isinstance(snippet, str) and snippet.strip():
            snippets[key] = snippet.strip()
            if _squash(snippet) not in haystack:
                needs_review.append(key)
        else:
            needs_review.append(key)
    return values, snippets, needs_review


ANC_PROMPT = """You fill one section of a pregnancy (antenatal care) home-visit form from what an ASHA health worker said.
The speech is usually Tamil (sometimes English or mixed) and comes from speech-to-text, so there is no punctuation.

Rules:
- Return JSON with exactly the given keys. Each key has {"value": ..., "snippet": ...}.
- Fill a value ONLY when the transcript says it. Otherwise value = null and snippet = null.
- Never guess, infer, diagnose or recommend. Do not fill a field from general knowledge.
- yes_no fields: "yes", "no", or "unknown" (the worker said she does not know: தெரியாது / தெரியல). Read each question carefully: a danger sign that is absent means "no".
- choice fields: one of the listed values, or null.
- Numbers: digits. Blood pressure "120 by 80" = upper 120, lower 80. Tamil number words: ரெண்டு=2, மூணு=3, நாலு=4, அஞ்சு=5, புள்ளி=decimal point.
- If the speaker corrects herself, use the last value.
- snippet: copy the exact words from the transcript that gave the value."""

ANC_CARD_PROMPT = """You fill a pregnancy (ANC) registration card from what an ASHA health worker said about a pregnant woman.
The speech is usually Tamil (sometimes English or mixed) and comes from speech-to-text, so there is no punctuation.

Rules:
- Return JSON with exactly the given keys. Each key has {"value": ..., "snippet": ...}.
- Fill a value ONLY when the transcript says it. Otherwise value = null and snippet = null. Never guess.
- Names and village: write them as spoken, in the same script as the transcript, without words like "name is".
- lmp_date: the first day of her last period, YYYY-MM-DD, only when a date is said ("last period was on 3rd October"); work it out from today's date given below; never after today. "5 months pregnant" is NOT a date: leave lmp_date null.
- age_years: whole number.
- choice fields: one of the listed values, or null. yes_no fields: "yes", "no", or "unknown".
- snippet: copy the exact words from the transcript that gave the value."""


async def extract(section: str, transcript: str, today: str | None = None, template_id: str = DEFAULT_TEMPLATE) -> ExtractResponse:
    fields = extractable_fields(section, template_id)
    if not fields:
        return ExtractResponse(values={}, snippets={}, engine="none", model=None)
    if template_id == "anc_home_visit":
        system = ANC_CARD_PROMPT if section == "card" else ANC_PROMPT
    else:
        system = CARD_PROMPT if section == "card" else SYSTEM_PROMPT
    content = await llm.chat_json(system, build_user_prompt(fields, transcript, today if section == "card" else None), build_schema(fields))
    try:
        raw = json.loads(content)
    except json.JSONDecodeError:
        raw = {}
    values, snippets, needs_review = post_check(raw, fields, transcript)
    s = get_settings()
    return ExtractResponse(values=values, snippets=snippets, needs_review=needs_review, engine=s.llm_provider, model=s.llm_model)
