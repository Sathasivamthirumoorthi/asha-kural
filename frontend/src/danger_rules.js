// Danger-sign check in plain code, from template.danger_rules. No AI here.
//
// - Shows the form's own wording (screen_text when the form names a medicine: medicine_hidden).
// - A rule whose field is empty (or "don't know") is reported as "not checked", never as safe.
// - Never fills Section D (referral): the worker decides.
// Pure functions; tested in frontend/tests/danger_rules.test.mjs.
import { isVisible } from "./validation.js";

const answered = (v) => v !== null && v !== undefined && v !== "unknown";

function compare(op, a, b) {
  switch (op) {
    case "eq": return a === b;
    case "lt": return typeof a === "number" && a < b;
    case "gt": return typeof a === "number" && a > b;
    case "lte": return typeof a === "number" && a <= b;
    case "gte": return typeof a === "number" && a >= b;
    default: return false;
  }
}

/**
 * @param template the HBNC template
 * @param values current visit values
 * @param ctx { visitDay, previousVisits: [{visit_day, values}] sorted by day (earlier visits only),
 *   week: weeks of pregnancy on the visit date (ANC; hides `shown_from_week` fields before it) }
 * @returns { matches: [{id, kind, text, page, fields}], notChecked: [{key, label_en, label_ta, unknown}] }
 */
export function checkDanger(template, values, { visitDay, previousVisits = [], week } = {}) {
  const fields = Object.fromEntries(template.sections.flatMap((s) => s.fields.map((f) => [f.key, f])));
  const previous = previousVisits.filter((v) => v.visit_day < visitDay).at(-1) ?? null;
  const matches = [];
  const notChecked = new Map();

  const visible = (key) => fields[key] && isVisible(fields[key], values, { week });
  const needs = (key) => {
    if (!visible(key)) return false; // e.g. baby questions after a newborn death
    if (!answered(values[key])) {
      const f = fields[key];
      notChecked.set(key, { key, label_en: f.label_en, label_ta: f.label_ta, unknown: values[key] === "unknown" });
      return false;
    }
    return true;
  };
  const textOf = (rule, which = "") => {
    const screen = rule[`screen_text${which}`];
    const form = rule[`form_text${which}`];
    return rule.medicine_hidden && screen ? screen : form;
  };
  // Two rules with the same advice (BP: upper >= 140, lower >= 90) show once, naming both fields.
  const add = (rule, kind, text, keys) => {
    const same = matches.find((m) => m.kind === kind && m.text === text);
    if (same) same.fields = [...new Set([...same.fields, ...keys])];
    else matches.push({ id: rule.id, kind, text, page: rule.book_page, fields: keys });
  };

  for (const rule of template.danger_rules) {
    const w = rule.when;
    if (!w.special) {
      if (needs(w.field) && compare(w.op, values[w.field], w.value)) add(rule, rule.kind, textOf(rule), [w.field]);
      continue;
    }
    if (w.special === "weight_not_gaining") {
      if (!visible(w.field)) continue;
      const before = previous?.values?.[w.field];
      if (typeof before !== "number") {
        // First visit (or no earlier weight): cannot compare.
        notChecked.set(`${w.field}:gain`, { key: w.field, label_en: "Weight gain (no earlier weight to compare)", label_ta: "எடை கூடுகிறதா (முந்தைய எடை இல்லை)", unknown: false });
        continue;
      }
      if (needs(w.field) && values[w.field] <= before) add(rule, rule.kind, textOf(rule), [w.field]);
      continue;
    }
    if (w.special === "jaundice_day1_or_after_14") {
      if (!needs(w.field) || values[w.field] !== "yes") continue;
      const sinceDay1 = visitDay === 1 || previousVisits.some((v) => v.visit_day === 1 && v.values?.[w.field] === "yes");
      if (sinceDay1 || visitDay > 14) add(rule, rule.kind, textOf(rule), [w.field]);
      continue;
    }
    if (w.special === "sepsis_count") {
      const counted = [];
      for (const key of w.fields) {
        if (!needs(key)) continue;
        if (values[key] !== "yes") continue;
        // Signs 1-3 count only when newly developed (absent on the previous visit).
        if (w.new_only.includes(key) && previous?.values?.[key] === "yes") continue;
        counted.push(key);
      }
      if (counted.length >= 2) add(rule, "refer", textOf(rule, "_two_or_more"), counted);
      else if (counted.length === 1) add(rule, "watch", rule.form_text_one, counted);
    }
  }
  const order = { refer: 0, watch: 1, advise: 2, record: 3 };
  matches.sort((a, b) => order[a.kind] - order[b.kind]);
  return { matches, notChecked: [...notChecked.values()] };
}
