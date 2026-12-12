// Step-by-step mode: the same visit form, one question per screen (like the guided
// checklist of the planned government app), with listen and speak for each question.
// Pure helpers here; the screen itself is in app.js (renderVisit). Both modes share the
// same answers, review and save, so switching never loses anything.
import { isVisible } from "./validation.js";

export const MODE_KEY = "asha-kural-visit-mode";
export const MODES = ["form", "steps"];

/** "form" (default) or "steps". */
export function visitMode(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(MODE_KEY) === "steps" ? "steps" : "form";
  } catch {
    return "form";
  }
}

export function setVisitMode(mode, storage = globalThis.localStorage) {
  try {
    storage?.setItem(MODE_KEY, mode === "steps" ? "steps" : "form");
  } catch {
    /* private mode: the choice lasts for this screen only */
  }
}

/**
 * The questions she is asked, in form order: visible, not filled by the app (auto) and not
 * the worker's own Section D / notes (those stay on the review screen, never asked of the mother).
 * The list changes with the answers (e.g. death details only when the baby is not alive).
 */
export function stepFields(template, values, ctx = {}) {
  const out = [];
  for (const s of template.sections) {
    if (s.worker_only) continue;
    for (const f of s.fields) {
      if (f.auto || f.worker_only || !isVisible(f, values, ctx)) continue;
      out.push({ ...f, section_id: s.id, section_ta: s.title_ta, section_en: s.title_en });
    }
  }
  return out;
}

const answered = (v) => v !== null && v !== undefined;

/** Index of the first question with no answer yet (or the last one when all are answered). */
export function firstOpenStep(steps, values) {
  const i = steps.findIndex((f) => !answered(values[f.key]));
  return i < 0 ? Math.max(0, steps.length - 1) : i;
}

/** Where to stand: the current key if it is still asked, else the next open question. */
export function stepIndex(steps, values, key) {
  const i = key ? steps.findIndex((f) => f.key === key) : -1;
  return i >= 0 ? i : firstOpenStep(steps, values);
}

/** Danger-sign matches raised by this one answer (shown on the step, straight away). */
export function stepDanger(result, key) {
  return result.matches.filter((m) => m.fields?.includes(key));
}

/** Move on by itself after a tap? Only for tap answers that raise no danger sign. */
export function autoAdvance(field, value, matches) {
  return ["yes_no", "choice"].includes(field.type) && answered(value) && matches.length === 0;
}

const UNIT = { F: "°F" };

/** The words read out for a question, in the app language. */
export function spokenQuestion(field, lang = "ta") {
  const q = lang === "en" ? field.label_en : field.label_ta;
  return field.unit ? `${q} (${UNIT[field.unit] ?? field.unit})` : q;
}

/** Recorded audio for a question, when the template has it (assets/audio/index.json lists them). */
export function audioFor(manifest, templateId, key, lang = "ta") {
  const file = manifest?.[templateId]?.[lang]?.[key];
  return file ? `assets/audio/${file}` : null;
}

/** Best phone voice for a language ("ta-IN"): exact match first, then the same language. */
export function pickVoice(voices, lang) {
  const base = lang.split("-")[0];
  return voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang?.replace("_", "-").startsWith(`${base}-`) || v.lang === base) ?? null;
}
