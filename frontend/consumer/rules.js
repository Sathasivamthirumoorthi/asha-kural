// PHC Register (demo consumer): its own column names, its own checks, its own monthly counts.
// Pure functions (tested in frontend/tests/consumer_rules.test.mjs). This page knows ASHA Kural only
// through the public Visit Feed (docs/FEED_API.md), like any outside system would.

const YES = "yes";

/** The register's own columns, filled from one feed event. */
export const COLUMNS = [
  ["mother", "Mother"],
  ["village", "Village"],
  ["asha", "ASHA"],
  ["programme", "Programme"],
  ["visit_no", "Visit no."],
  ["visit_date", "Visit date"],
  ["weight", "Weight (kg)"],
  ["temp", "Temp (°F)"],
  ["bp", "BP"],
  ["hb", "Hb (g/dL)"],
  ["jaundice", "Jaundice"],
  ["vaccines", "BCG / OPV / HepB"],
  ["danger", "Danger signs"],
  ["referred", "Referred"],
];

const yn = (v) => (v === YES ? "Yes" : v === "no" ? "No" : v === "unknown" ? "Don't know" : null);

/** One register row (its own words) + how many of its fields came filled from the feed. */
export function mapRow(event) {
  const v = event.visit;
  const x = v.values ?? {};
  const b = event.beneficiary ?? {};
  const hbnc = v.template_id === "hbnc_home_visit";
  const vacc = [x.baby_bcg, x.baby_opv, x.baby_hepb];
  const row = {
    mother: b.mother_name ?? null,
    village: b.village ?? null,
    asha: v.asha_name ?? null,
    programme: hbnc ? "Newborn (HBNC)" : "Pregnancy (ANC)",
    visit_no: hbnc ? `Day ${v.visit_day}` : `ANC ${v.visit_day}`,
    visit_date: v.visit_date ?? null,
    weight: hbnc ? x.baby_weight_kg ?? null : x.weight_kg ?? null,
    temp: hbnc ? x.baby_temp_f ?? null : null,
    bp: !hbnc && x.bp_systolic && x.bp_diastolic ? `${x.bp_systolic}/${x.bp_diastolic}` : null,
    hb: hbnc ? null : x.hb_g_dl ?? null,
    jaundice: hbnc ? yn(x.baby_jaundice) : null,
    vaccines: hbnc && vacc.some((a) => a != null) ? vacc.map((a) => yn(a) ?? "–").join(" / ") : null,
    danger: (v.danger_matches ?? []).length ? (v.danger_matches ?? []).map((d) => d.id.replaceAll("_", " ")).join(", ") : "None",
    referred: yn(referredValue(v)),
  };
  const filled = Object.values(row).filter((a) => a != null && a !== "").length;
  return { row, filled };
}

function referredValue(v) {
  const x = v.values ?? {};
  const all = [x.baby_referred, x.mother_referred, x.woman_referred];
  if (all.includes(YES)) return YES;
  return all.find((a) => a != null) ?? null;
}

/** The PHC's own rules (stricter than the phone's; never the same range checks the server already does). */
export function check(event) {
  const v = event.visit;
  const x = v.values ?? {};
  const referred = referredValue(v) === YES;
  if (v.template_id === "hbnc_home_visit" && typeof x.baby_weight_kg === "number" && x.baby_weight_kg < 2.0 && !referred) {
    return { status: "rejected", reason: "Low weight: PHC needs a referral" };
  }
  if ((v.danger_matches ?? []).some((d) => d.kind === "refer") && !referred) {
    return { status: "rejected", reason: "Danger sign: referral missing" };
  }
  return { status: "accepted", reason: null };
}

/**
 * Apply one event to the register (a map id -> entry). A correction replaces the visit it corrects.
 * Returns the new entry.
 */
export function apply(register, event) {
  const { row, filled } = mapRow(event);
  const result = check(event);
  const entry = { id: event.visit.id, event, row, filled, ...result, updated: Boolean(event.visit.corrects), received_at: new Date().toISOString() };
  if (event.visit.corrects) delete register[event.visit.corrects];
  register[entry.id] = entry;
  return entry;
}

/** HMIS-style counts for one month ("YYYY-MM"), latest visit per person + programme + visit number. */
export function hmisCounts(register, month) {
  const latest = new Map();
  for (const e of Object.values(register)) {
    const v = e.event.visit;
    if (!(v.visit_date ?? "").startsWith(month)) continue;
    const key = `${e.event.beneficiary?.id}|${v.template_id}|${v.visit_day}`;
    const prev = latest.get(key);
    if (!prev || (prev.event.visit.confirmed_at ?? "") < (v.confirmed_at ?? "")) latest.set(key, e);
  }
  const list = [...latest.values()];
  const hbnc = list.filter((e) => e.event.visit.template_id === "hbnc_home_visit");
  const lowWeightBabies = new Set(hbnc.filter((e) => typeof e.event.visit.values?.baby_weight_kg === "number" && e.event.visit.values.baby_weight_kg < 2.5).map((e) => e.event.beneficiary?.id));
  return {
    newborn_visits: hbnc.length,
    anc_visits: list.length - hbnc.length,
    low_weight_babies: lowWeightBabies.size,
    referrals: list.filter((e) => referredValue(e.event.visit) === YES).length,
    danger_found: list.filter((e) => (e.event.visit.danger_matches ?? []).length).length,
  };
}
