// HBNC card (Annexure 1a): the ASHA opens one for every birth in her village. Pure functions, no DOM;
// tested in frontend/tests/beneficiary.test.mjs. Server checks live in backend/app/models.py (Beneficiary).
import { babyDay } from "./schedule.js";

// Choices: values match backend/app/models.py; English wording and order as printed on Annexure 1a.
export const PLACES = [
  { value: "public", ta: "அரசு மருத்துவமனை", en: "Health facility – Public" },
  { value: "private", ta: "தனியார் மருத்துவமனை", en: "Health facility – Private" },
  { value: "home", ta: "வீடு", en: "Home" },
];
export const MODES = [
  { value: "normal", ta: "சுகப்பிரசவம்", en: "Normal" },
  { value: "assisted", ta: "கருவி உதவியுடன்", en: "Assisted" },
  { value: "c_section", ta: "அறுவை சிகிச்சை", en: "C Section" },
];
export const SEXES = [
  { value: "male", ta: "ஆண்", en: "Male" },
  { value: "female", ta: "பெண்", en: "Female" },
];
export const BREASTFEEDING = [
  { value: "lt_1h", ta: "1 மணிக்குள்", en: "< 1 hr" },
  { value: "1_4h", ta: "1–4 மணி", en: "1 – 4 hrs" },
  { value: "4_24h", ta: "4–24 மணி", en: "4.1 hrs to 24 hr" },
  { value: "gt_24h", ta: "24 மணிக்கு மேல்", en: "> 24 hr" },
];
export const YES_NO = [
  { value: true, ta: "ஆம்", en: "Yes" },
  { value: false, ta: "இல்லை", en: "No" },
];

/**
 * Annexure 1a, "Mother-Newborn Home Visit Card": every field the ASHA fills, in the order and English
 * wording printed on the official form (read left to right, row by row). The new-birth form, the card
 * on screen and the exported PDF all follow this order. (Supervisor signature and date: the ANM, on paper.)
 */
// `short`: the label inside a row that has its own title on the form (discharge: "Mother", "Baby").
export const DISCHARGE_ROW = "Date of Discharge of Institutional Delivery";
export const ANNEX_1A = [
  { key: "village", en: "Village", ta: "கிராமம்", kind: "text" },
  { key: "sub_center", en: "Sub-Center", ta: "துணை சுகாதார நிலையம்", kind: "text" },
  { key: "block", en: "Block", ta: "வட்டாரம்", kind: "text" },
  { key: "mother_name", en: "Mother's name", ta: "தாயின் பெயர்", kind: "text", required: true },
  { key: "father_name", en: "Father's name", ta: "தந்தையின் பெயர்", kind: "text" },
  { key: "asha_name", en: "ASHA's Name", ta: "ஆஷா பெயர்", kind: "text" },
  { key: "delivery_date", en: "Date of delivery", ta: "பிரசவ தேதி", kind: "date", required: true },
  { key: "delivery_place", en: "Place of delivery", ta: "பிரசவ இடம்", kind: "choice", options: PLACES, required: true },
  { key: "baby_sex", en: "Sex of baby", ta: "குழந்தையின் பாலினம்", kind: "choice", options: SEXES },
  { key: "delivery_mode", en: "Mode of delivery", ta: "பிரசவ முறை", kind: "choice", options: MODES, required: true },
  { key: "still_birth", en: "Still Birth", ta: "இறந்து பிறந்ததா?", kind: "choice", options: YES_NO },
  { key: "breastfeeding_started", en: "Breast feeding started", ta: "தாய்ப்பால் தொடங்கியது", kind: "choice", options: BREASTFEEDING },
  { key: "discharge_date_mother", en: "Date of Discharge of Institutional Delivery: Mother", ta: "மருத்துவமனையிலிருந்து வீடு: தாய்", kind: "date", institutional: true, short: "Mother" },
  { key: "discharge_date_baby", en: "Date of Discharge of Institutional Delivery: Baby", ta: "மருத்துவமனையிலிருந்து வீடு: குழந்தை", kind: "date", institutional: true, short: "Baby" },
  { key: "birth_weight_g", en: "Birth Weight (gms.)", ta: "பிறப்பு எடை (கிராம்)", kind: "weight" },
  { key: "birth_registration", en: "Birth Registration", ta: "பிறப்பு பதிவு", kind: "choice", options: YES_NO },
  { key: "mcts_id", en: "MCTS ID No.", ta: "MCTS எண்", kind: "text" },
];

/** How a stored card value reads on screen: the option's form wording, a date as DD/MM/YYYY like the PDF, "—" when empty. */
export function cardAnswer(field, value) {
  if (value === null || value === undefined || value === "") return "—";
  if (field.kind === "choice") return field.options.find((o) => o.value === value)?.en ?? String(value);
  if (field.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : value;
  if (field.kind === "weight") return `${value} gms.`;
  return String(value);
}

// Fields that set the visit days. Once a visit is confirmed, changing them would move days already done.
export const SCHEDULE_FIELDS = ["delivery_date", "delivery_place", "delivery_mode"];
// Carried from the last card to the next one: the same ASHA works the same area.
export const PROFILE_FIELDS = ["asha_name", "village", "sub_center", "block"];
const TEXT_FIELDS = ["mother_name", "father_name", ...PROFILE_FIELDS, "mcts_id"];
const DATE_FIELDS = ["delivery_date", "discharge_date_mother", "discharge_date_baby"];
// A missed day-42 visit stays actionable one more week (schedule.js), so a card older than that has no visits left.
export const MAX_BABY_DAY = 48;
const MAX_TEXT = 60;

const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const oneOf = (list, v) => list.some((o) => o.value === v);

/** Form values → card fields: trims text, empty → null, birth weight in kg (e.g. 2.8) → grams. */
export function cleanCard(values) {
  const c = { ...values };
  for (const k of TEXT_FIELDS) {
    const s = typeof c[k] === "string" ? c[k].trim().replace(/\s+/g, " ") : c[k];
    c[k] = s === "" || s === undefined ? null : s;
  }
  for (const k of DATE_FIELDS) if (c[k] === "" || c[k] === undefined) c[k] = null;
  let w = c.birth_weight_g;
  if (typeof w === "string") w = w.trim().replace(",", ".") === "" ? null : Number(w.trim().replace(",", "."));
  if (typeof w === "number" && w > 0 && w < 10) w = Math.round(w * 1000); // said in kg
  c.birth_weight_g = w ?? null;
  // A home birth has no discharge.
  if (c.delivery_place === "home") c.discharge_date_mother = c.discharge_date_baby = null;
  return c;
}

/**
 * Checks a cleaned card. Returns {field: message}; empty object = OK.
 * @param before the stored card when editing (schedule fields stay fixed once a visit exists)
 */
export function validateCard(c, today, { before = null, hasVisits = false } = {}) {
  const e = {};
  if (!c.mother_name) e.mother_name = "Write the mother's name · தாயின் பெயர் தேவை";
  for (const k of TEXT_FIELDS) if (typeof c[k] === "string" && c[k].length > MAX_TEXT) e[k] = `At most ${MAX_TEXT} letters`;

  if (!c.delivery_date) e.delivery_date = "Choose the delivery date · பிரசவ தேதி தேவை";
  else if (!isIso(c.delivery_date)) e.delivery_date = "Not a valid date";
  else if (c.delivery_date > today) e.delivery_date = "Delivery date cannot be in the future";
  else if (babyDay(c.delivery_date, today) > MAX_BABY_DAY) e.delivery_date = "More than 6 weeks ago: the HBNC visits are over";

  if (!oneOf(PLACES, c.delivery_place)) e.delivery_place = "Choose where the baby was born";
  if (!oneOf(MODES, c.delivery_mode)) e.delivery_mode = "Choose the type of delivery";
  else if (c.delivery_mode === "c_section" && c.delivery_place === "home") e.delivery_mode = "A C-section is not done at home: check the place";

  if (c.baby_sex != null && !oneOf(SEXES, c.baby_sex)) e.baby_sex = "Choose girl or boy";
  if (c.breastfeeding_started != null && !oneOf(BREASTFEEDING, c.breastfeeding_started)) e.breastfeeding_started = "Choose a time";
  for (const k of ["still_birth", "birth_registration"]) if (c[k] != null && typeof c[k] !== "boolean") e[k] = "Choose yes or no";

  const w = c.birth_weight_g;
  if (w != null && (!Number.isInteger(w) || w < 300 || w > 7000)) e.birth_weight_g = "Write the weight in grams, for example 2800";

  for (const k of ["discharge_date_mother", "discharge_date_baby"]) {
    const d = c[k];
    if (d == null) continue;
    if (!isIso(d)) e[k] = "Not a valid date";
    else if (d > today) e[k] = "Cannot be in the future";
    else if (isIso(c.delivery_date) && d < c.delivery_date) e[k] = "Cannot be before the delivery date";
  }

  if (before && hasVisits) {
    for (const k of SCHEDULE_FIELDS) if (c[k] !== before[k]) e[k] = "A visit is already saved: this cannot change now";
  }
  return e;
}

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((n) => n.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** The record to store: a new card gets a phone-made UUID; an edit keeps id and created_at and goes back to "to sync". */
export function cardRecord(clean, before = null, now = new Date().toISOString()) {
  return {
    ...(before ?? {}),
    ...clean,
    id: before?.id ?? uuid(),
    created_at: before?.created_at ?? now,
    updated_at: now,
    sync_status: "local",
  };
}

/** Empty card for a new birth: today's date, the ASHA's area from her last card. */
export function blankCard(profile = {}, today) {
  return {
    mother_name: "",
    father_name: "",
    delivery_date: today,
    delivery_place: null,
    delivery_mode: null,
    baby_sex: null,
    still_birth: null,
    breastfeeding_started: null,
    birth_weight_g: null,
    discharge_date_mother: null,
    discharge_date_baby: null,
    birth_registration: null,
    mcts_id: "",
    ...Object.fromEntries(PROFILE_FIELDS.map((k) => [k, profile[k] ?? ""])),
  };
}

/**
 * Answers a newborn visit starts with when the baby is known to have died: a still birth on the card,
 * or "baby not alive" at an earlier visit. The form then skips the baby questions (only the mother is
 * examined), instead of asking again. Death details come from that earlier visit (still birth: the
 * delivery date). Returns {key: value} or null.
 */
/**
 * Answers that do not go back once given (vaccines, scheme registered, birth plan...), marked
 * `carry_forward` in the template: taken from the newest earlier visit that has a real answer.
 * Never carries a blank, "unknown", "no" or "none": those are asked again (and null is never "no").
 * `carry_forward` can be a list of the answers that carry: Td carries only "td2_or_booster", because
 * after the first dose she still needs the second.
 */
export function carriedAnswers(fields, earlierVisits = []) {
  const newestFirst = [...earlierVisits].sort((x, y) => y.visit_day - x.visit_day);
  const out = {};
  for (const f of fields) {
    if (!f.carry_forward) continue;
    const v = newestFirst.map((visit) => visit.values?.[f.key]).find((x) => x !== null && x !== undefined && x !== "");
    if (v === undefined || v === "unknown" || v === "no" || v === "none") continue;
    if (Array.isArray(f.carry_forward) && !f.carry_forward.includes(v)) continue;
    out[f.key] = v;
  }
  return out;
}

export function carriedDeath(b, earlierVisits = []) {
  if (b?.still_birth === true) return { baby_alive: "no", baby_death_date: b.delivery_date ?? null };
  const died = [...earlierVisits].sort((x, y) => x.visit_day - y.visit_day).find((v) => v.values?.baby_alive === "no");
  if (!died) return null;
  const out = { baby_alive: "no" };
  for (const k of ["baby_death_date", "baby_death_time", "baby_death_place"]) out[k] = died.values[k] ?? null;
  return out;
}
