"""Server-side validation. Must match frontend/src/validation.js.

Rules:
- null   = never said.  "unknown" = worker answered "don't know". Never turn either into "no".
- Unknown keys are rejected.
- worker_only fields must never come from extraction.
"""
from typing import Any

from .template import DEFAULT_TEMPLATE, all_fields

YES_NO = {"yes", "no", "unknown"}


def validate_value(field: dict, value: Any) -> str | None:
    """Return an error message, or None if the value is fine."""
    if value is None or value == "unknown":
        return None
    t = field["type"]
    if t == "yes_no":
        return None if value in YES_NO else "must be yes / no / unknown"
    if t in ("integer", "number"):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return "must be a number"
        if t == "integer" and not float(value).is_integer():
            return "must be a whole number"
        if "min" in field and value < field["min"]:
            return f"below {field['min']}"
        if "max" in field and value > field["max"]:
            return f"above {field['max']}"
        return None
    if t == "choice":
        return None if value in [o["value"] for o in field.get("options", [])] else "not one of the choices"
    if t in ("text", "date"):
        if not isinstance(value, str):
            return "must be text"
        if len(value) > field.get("max_len", 200):
            return "too long"
        return None
    return f"unsupported type {t}"


def validate_values(values: dict[str, Any], *, from_extraction: bool = False, template_id: str = DEFAULT_TEMPLATE) -> dict[str, str]:
    """Return {key: error}. Empty dict means valid."""
    fields = all_fields(template_id)
    errors: dict[str, str] = {}
    for key, value in values.items():
        field = fields.get(key)
        if field is None:
            errors[key] = "unknown field"
            continue
        if from_extraction and field.get("worker_only") and value is not None:
            errors[key] = "worker-only field cannot be filled by extraction"
            continue
        err = validate_value(field, value)
        if err:
            errors[key] = err
    return errors
