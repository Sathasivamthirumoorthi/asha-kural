// Pregnancy (ANC) card: the ASHA opens one when she finds a pregnant woman in her area.
// Pure functions, no DOM; tested in frontend/tests/anc.test.mjs. Server checks: backend/app/models.py.
import { ANC_TEMPLATE_ID, eddFrom, pregnancyWeek } from "./schedule.js";
import { PROFILE_FIELDS, YES_NO, cardRecord } from "./beneficiary.js";

export const GRAVIDA = [
  { value: "g1", ta: "முதல்", en: "First" },
  { value: "g2", ta: "இரண்டாவது", en: "Second" },
  { value: "g3plus", ta: "மூன்று அல்லது மேல்", en: "Third or more" },
];

// Same shape as ANNEX_1A (beneficiary.js), so the card screen draws either one.
export const ANC_CARD = [
  { key: "village", en: "Village", ta: "கிராமம்", kind: "text" },
  { key: "sub_center", en: "Sub-Center", ta: "துணை சுகாதார நிலையம்", kind: "text" },
  { key: "block", en: "Block", ta: "வட்டாரம்", kind: "text" },
  { key: "mother_name", en: "Pregnant woman's name", ta: "கர்ப்பிணியின் பெயர்", kind: "text", required: true },
  { key: "husband_name", en: "Husband's name", ta: "கணவர் பெயர்", kind: "text" },
  { key: "asha_name", en: "ASHA's Name", ta: "ஆஷா பெயர்", kind: "text" },
  { key: "age_years", en: "Age (years)", ta: "வயது", kind: "number" },
  { key: "lmp_date", en: "First day of last period (LMP)", ta: "கடைசி மாதவிடாய் முதல் நாள்", kind: "date", required: true },
  { key: "edd", en: "Expected date of delivery (EDD)", ta: "எதிர்பார்க்கும் பிரசவ தேதி", kind: "date", computed: true },
  { key: "gravida", en: "Which pregnancy is this?", ta: "இது எத்தனையாவது கர்ப்பம்?", kind: "choice", options: GRAVIDA },
  { key: "past_problem", en: "Problem in an earlier pregnancy or delivery?", ta: "முந்தைய கர்ப்பம் / பிரசவத்தில் பிரச்சனை?", kind: "choice", options: YES_NO, hideIf: { gravida: "g1" } },
  { key: "rch_id", en: "RCH ID No.", ta: "RCH எண்", kind: "text" },
];

// The LMP sets the check-up weeks: it cannot change once a check-up is saved.
export const ANC_SCHEDULE_FIELDS = ["lmp_date"];
const TEXT_FIELDS = ["mother_name", "husband_name", ...PROFILE_FIELDS, "rch_id"];
const MAX_TEXT = 60;
const MAX_WEEKS = 42;

const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export function blankAncCard(profile = {}) {
  return {
    program: ANC_TEMPLATE_ID,
    mother_name: "",
    husband_name: "",
    age_years: null,
    lmp_date: null,
    edd: null,
    gravida: null,
    past_problem: null,
    rch_id: "",
    ...Object.fromEntries(PROFILE_FIELDS.map((k) => [k, profile[k] ?? ""])),
  };
}

/** Form values -> card fields: trimmed text, empty -> null, age as a number, EDD from the LMP. */
export function cleanAncCard(values) {
  const c = { ...values, program: ANC_TEMPLATE_ID };
  for (const k of TEXT_FIELDS) {
    const s = typeof c[k] === "string" ? c[k].trim().replace(/\s+/g, " ") : c[k];
    c[k] = s === "" || s === undefined ? null : s;
  }
  if (c.lmp_date === "" || c.lmp_date === undefined) c.lmp_date = null;
  const age = typeof c.age_years === "string" ? c.age_years.trim() : c.age_years;
  c.age_years = age === "" || age === null || age === undefined ? null : Number(age);
  c.edd = isIso(c.lmp_date) ? eddFrom(c.lmp_date) : null;
  if (c.gravida === "g1") c.past_problem = null; // no earlier pregnancy
  return c;
}

export function validateAncCard(c, today, { before = null, hasVisits = false } = {}) {
  const e = {};
  if (!c.mother_name) e.mother_name = "Write her name · பெயர் தேவை";
  for (const k of TEXT_FIELDS) if (typeof c[k] === "string" && c[k].length > MAX_TEXT) e[k] = `At most ${MAX_TEXT} letters`;
  if (c.age_years != null && (!Number.isInteger(c.age_years) || c.age_years < 14 || c.age_years > 50)) e.age_years = "Age in years, 14 to 50";
  if (!c.lmp_date) e.lmp_date = "Choose the first day of her last period · தேதி தேவை";
  else if (!isIso(c.lmp_date)) e.lmp_date = "Not a valid date";
  else if (c.lmp_date > today) e.lmp_date = "Cannot be in the future";
  else if (pregnancyWeek(c.lmp_date, today) > MAX_WEEKS) e.lmp_date = "More than 42 weeks ago: check the date";
  if (c.gravida != null && !GRAVIDA.some((o) => o.value === c.gravida)) e.gravida = "Choose one";
  if (c.past_problem != null && typeof c.past_problem !== "boolean") e.past_problem = "Choose yes or no";
  if (before && hasVisits && c.lmp_date !== before.lmp_date) e.lmp_date = "A check-up is already saved: this cannot change now";
  return e;
}

export const ancRecord = cardRecord;

/** "20 weeks pregnant · EDD 12 Apr" style facts for lists. */
export function pregnancyLine(b, today) {
  const w = pregnancyWeek(b.lmp_date, today);
  return { week: w, month: Math.min(9, Math.floor(w / 4.345) + 1) };
}
