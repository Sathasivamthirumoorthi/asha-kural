// Browser validation. Must match backend/app/validation.py.
// null = never said; "unknown" = worker said "don't know". Never turn either into "no".

const YES_NO = new Set(["yes", "no", "unknown"]);

/** Error message for one value, or null when fine. */
export function validateValue(field, value) {
  if (value === null || value === undefined || value === "unknown") return null;
  switch (field.type) {
    case "yes_no":
      return YES_NO.has(value) ? null : "must be yes / no / unknown";
    case "integer":
    case "number": {
      if (typeof value !== "number" || Number.isNaN(value)) return "must be a number";
      if (field.type === "integer" && !Number.isInteger(value)) return "must be a whole number";
      if (field.min !== undefined && value < field.min) return `below ${field.min}`;
      if (field.max !== undefined && value > field.max) return `above ${field.max}`;
      return null;
    }
    case "choice":
      return (field.options ?? []).some((o) => o.value === value) ? null : "not one of the choices";
    case "text":
    case "date":
      if (typeof value !== "string") return "must be text";
      if (value.length > (field.max_len ?? 200)) return "too long";
      return null;
    default:
      return `unsupported type ${field.type}`;
  }
}

/** { key: error } for all values; empty object means valid. */
export function validateValues(values, fieldsByKey, { fromExtraction = false } = {}) {
  const errors = {};
  for (const [key, value] of Object.entries(values)) {
    const field = fieldsByKey[key];
    if (!field) {
      errors[key] = "unknown field";
      continue;
    }
    if (fromExtraction && field.worker_only && value !== null && value !== undefined) {
      errors[key] = "worker-only field cannot be filled by extraction";
      continue;
    }
    const err = validateValue(field, value);
    if (err) errors[key] = err;
  }
  return errors;
}

/** Map of key -> field for a template. */
export function fieldsByKey(template) {
  return Object.fromEntries(template.sections.flatMap((s) => s.fields.map((f) => [f.key, f])));
}

/**
 * True when a field is visible given current values (template `hidden_unless` / `hidden_if`).
 * ctx.week: completed weeks of pregnancy on the visit date (ANC). A field with `shown_from_week`
 * hides before that week; when the week is not known the field shows.
 */
export function isVisible(field, values, ctx = {}) {
  if (typeof field.shown_from_week === "number" && typeof ctx.week === "number" && ctx.week < field.shown_from_week) return false;
  if (field.hidden_if && Object.entries(field.hidden_if).some(([k, v]) => values[k] === v)) return false;
  if (!field.hidden_unless) return true;
  return Object.entries(field.hidden_unless).every(([k, v]) => values[k] === v);
}
