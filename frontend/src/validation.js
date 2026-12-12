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
 * Why a field is skipped as "not applicable", or null. Only `hidden_if` (e.g. baby questions after a
 * newborn death) and `shown_from_week` count: a `hidden_unless` follow-up (referral details before a
 * "yes") is not a skip, it simply has not come up.
 * @returns {kind:"answer", key, value} | {kind:"week", from, week} | null
 */
export function skipReason(field, values, ctx = {}) {
  if (typeof field.shown_from_week === "number" && typeof ctx.week === "number" && ctx.week < field.shown_from_week) {
    return { kind: "week", from: field.shown_from_week, week: ctx.week };
  }
  const hit = field.hidden_if && Object.entries(field.hidden_if).find(([k, v]) => values[k] === v);
  return hit ? { kind: "answer", key: hit[0], value: hit[1] } : null;
}

const ANSWER_WORD = { yes: { ta: "ஆம்", en: "Yes" }, no: { ta: "இல்லை", en: "No" } };

/**
 * One line per reason for the skipped questions of a section, so the worker sees why they are gone.
 * @param fields key -> field (to name the question that caused the skip)
 * @returns [{ta, en, keys}]
 */
export function skipNotes(sectionFields, values, ctx = {}, fields = {}) {
  const groups = new Map();
  for (const f of sectionFields) {
    if (f.auto) continue;
    const r = skipReason(f, values, ctx);
    if (!r) continue;
    const id = r.kind === "week" ? `week:${r.from}` : `${r.key}=${r.value}`;
    if (!groups.has(id)) groups.set(id, { r, keys: [] });
    groups.get(id).keys.push(f);
  }
  return [...groups.values()].map(({ r, keys }) => {
    const n = keys.length;
    if (r.kind === "week") {
      const q = n === 1 ? keys[0] : null;
      return {
        keys: keys.map((f) => f.key),
        en: `${q ? `“${q.label_en}”` : `${n} questions`}: asked from week ${r.from} of pregnancy. She is in week ${r.week}.`,
        ta: `${q ? `“${q.label_ta}”` : `${n} கேள்விகள்`}: கர்ப்பத்தின் ${r.from}வது வாரத்திலிருந்து கேட்கப்படும். இப்போது ${r.week}வது வாரம்.`,
      };
    }
    const by = fields[r.key];
    const word = ANSWER_WORD[r.value] ?? { ta: r.value, en: r.value };
    return {
      keys: keys.map((f) => f.key),
      en: `${n === 1 ? "1 question" : `${n} questions`} skipped: “${by?.label_en ?? r.key}” is ${word.en}. Change that answer to bring ${n === 1 ? "it" : "them"} back.`,
      ta: `${n} கேள்வி${n === 1 ? "" : "கள்"} தவிர்க்கப்பட்டன: “${by?.label_ta ?? r.key}” = ${word.ta}. அந்த பதிலை மாற்றினால் மீண்டும் வரும்.`,
    };
  });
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
