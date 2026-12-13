// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";
import { blankCard, cardRecord, carriedAnswers, cleanCard, validateCard } from "../src/beneficiary.js";
import { readFileSync } from "node:fs";
import { actionableVisit } from "../src/schedule.js";

const TODAY = "2026-11-29";
const ok = (kw = {}) => cleanCard({ ...blankCard({ asha_name: "Selvi", village: "Pudur" }, TODAY), mother_name: "Kala", delivery_place: "home", delivery_mode: "normal", ...kw });

test("a home birth today is valid and its Day 1 visit is due now", () => {
  const c = ok();
  assert.deepEqual(validateCard(c, TODAY), {});
  assert.deepEqual(actionableVisit(c, [], TODAY), { day: 1, date: TODAY, status: "due" });
});

test("blank card is prefilled with today and the ASHA's area", () => {
  const b = blankCard({ asha_name: "Selvi", village: "Pudur", block: "Thiruvallur" }, TODAY);
  assert.equal(b.delivery_date, TODAY);
  assert.equal(b.asha_name, "Selvi");
  assert.equal(b.block, "Thiruvallur");
  assert.equal(b.sub_center, "");
});

test("mother name, date, place and type of delivery are required", () => {
  const e = validateCard(cleanCard({ ...blankCard({}, TODAY), mother_name: "  ", delivery_date: "" }), TODAY);
  assert.deepEqual(Object.keys(e).sort(), ["delivery_date", "delivery_mode", "delivery_place", "mother_name"]);
});

test("delivery date: not in the future, not past the HBNC window", () => {
  assert.ok(validateCard(ok({ delivery_date: "2026-11-30" }), TODAY).delivery_date);
  assert.ok(validateCard(ok({ delivery_date: "2026-10-01" }), TODAY).delivery_date); // day 60
  assert.deepEqual(validateCard(ok({ delivery_date: "2026-10-18" }), TODAY), {}); // day 43: day 42 still overdue
});

test("a C-section is not done at home", () => {
  assert.ok(validateCard(ok({ delivery_mode: "c_section" }), TODAY).delivery_mode);
  assert.deepEqual(validateCard(ok({ delivery_place: "public", delivery_mode: "c_section" }), TODAY), {});
});

test("birth weight: grams, kg is converted, out of range is refused", () => {
  assert.equal(cleanCard({ birth_weight_g: "2.8" }).birth_weight_g, 2800);
  assert.equal(cleanCard({ birth_weight_g: "2,45" }).birth_weight_g, 2450);
  assert.equal(cleanCard({ birth_weight_g: "3100" }).birth_weight_g, 3100);
  assert.equal(cleanCard({ birth_weight_g: "" }).birth_weight_g, null);
  assert.ok(validateCard(ok({ birth_weight_g: "12" }), TODAY).birth_weight_g);
  assert.ok(validateCard(ok({ birth_weight_g: "abc" }), TODAY).birth_weight_g);
});

test("discharge dates: none for a home birth, not before delivery", () => {
  const home = ok({ discharge_date_mother: "2026-11-29" });
  assert.equal(home.discharge_date_mother, null);
  const inst = ok({ delivery_place: "public", delivery_date: "2026-11-27", discharge_date_baby: "2026-11-26" });
  assert.ok(validateCard(inst, TODAY).discharge_date_baby);
});

test("text is trimmed and empty text becomes null (not an empty string)", () => {
  const c = ok({ mother_name: "  Kala   Devi ", father_name: " ", mcts_id: "" });
  assert.equal(c.mother_name, "Kala Devi");
  assert.equal(c.father_name, null);
  assert.equal(c.mcts_id, null);
});

test("unanswered choices stay null, never false", () => {
  const c = ok();
  assert.equal(c.still_birth, null);
  assert.equal(c.birth_registration, null);
  assert.equal(c.baby_sex, null);
});

test("once a visit is saved, date, place and type of delivery cannot change", () => {
  const before = cardRecord(ok());
  const moved = ok({ delivery_date: "2026-11-28" });
  assert.ok(validateCard(moved, TODAY, { before, hasVisits: true }).delivery_date);
  assert.deepEqual(validateCard(moved, TODAY, { before, hasVisits: false }), {});
  assert.deepEqual(validateCard(ok({ father_name: "Raju" }), TODAY, { before, hasVisits: true }), {});
});

test("new card gets a UUID; an edit keeps id and created_at and goes back to sync", () => {
  const a = cardRecord(ok(), null, "2026-11-29T08:00:00.000Z");
  assert.match(a.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(a.sync_status, "local");
  const b = cardRecord(ok({ father_name: "Raju" }), { ...a, sync_status: "synced" }, "2026-11-29T09:00:00.000Z");
  assert.equal(b.id, a.id);
  assert.equal(b.created_at, a.created_at);
  assert.equal(b.updated_at, "2026-11-29T09:00:00.000Z");
  assert.equal(b.sync_status, "local");
  assert.equal(b.father_name, "Raju");
});

test("on-screen card has every Annexure 1a field, in the template's (official form) order", async () => {
  const { ANNEX_1A, cardAnswer } = await import("../src/beneficiary.js");
  const { readFileSync } = await import("node:fs");
  const template = JSON.parse(readFileSync(new URL("../assets/hbnc_home_visit.v1.json", import.meta.url), "utf8"));
  assert.deepEqual(ANNEX_1A.map((f) => f.key), template.header_from_beneficiary);
  const place = ANNEX_1A.find((f) => f.key === "delivery_place");
  assert.equal(cardAnswer(place, "public"), "Health facility – Public");
  assert.equal(cardAnswer(place, null), "—");
  assert.equal(cardAnswer({ kind: "date" }, "2026-11-29"), "29/11/2026"); // as on the PDF
  assert.equal(cardAnswer(ANNEX_1A.find((f) => f.key === "still_birth"), false), "No");
});

test("demo data reloads itself only when the phone has nothing the worker made", async () => {
  const { demoOnly, DEMO_ID_PREFIX } = await import("../src/store.js");
  const demo = { id: `${DEMO_ID_PREFIX}000000000001`, mother_name: "Kavitha" };
  const seedVisit = { capture: { source: "demo_seed" } };
  assert.equal(demoOnly({ beneficiaries: [demo], visits: [seedVisit], drafts: [] }), true);
  // A new birth with no visit yet must never be wiped by the reload.
  assert.equal(demoOnly({ beneficiaries: [demo, cardRecord(ok())], visits: [seedVisit], drafts: [] }), false);
  // Neither must an edited demo card, a saved visit or a half-filled form.
  assert.equal(demoOnly({ beneficiaries: [{ ...demo, updated_at: "2026-11-29T09:00:00Z" }] }), false);
  assert.equal(demoOnly({ beneficiaries: [demo], visits: [{ capture: { source: "voice" } }] }), false);
  assert.equal(demoOnly({ beneficiaries: [demo], drafts: [{}] }), false);
});

test("carry forward: given vaccines and plans come from the newest earlier visit; blanks, no, none and unknown never", () => {
  const tpl = (f) => JSON.parse(readFileSync(new URL(`../assets/${f}`, import.meta.url), "utf8"));
  const hbnc = tpl("hbnc_home_visit.v1.json").sections.flatMap((s) => s.fields);
  const visits = [
    { visit_day: 3, values: { baby_bcg: "yes", baby_opv: "no", baby_hepb: "unknown", facilitator_name: "Kala", baby_temp_f: 98.6, dpt1_received: null } },
    { visit_day: 7, values: { baby_bcg: null, baby_opv: "yes", baby_hepb: null, baby_jaundice: "yes" } },
  ];
  assert.deepEqual(carriedAnswers(hbnc, visits), { baby_bcg: "yes", baby_opv: "yes", facilitator_name: "Kala" });
  // Danger signs and measurements are never carried.
  for (const f of hbnc.filter((f) => f.carry_forward)) assert.ok(!/temp|weight|jaundice|sepsis|breath|referr/.test(f.key), f.key);
  const anc = tpl("anc_home_visit.v1.json").sections.flatMap((s) => s.fields);
  assert.deepEqual(carriedAnswers(anc, [{ visit_day: 1, values: { td_dose: "none", benefit_registered: "yes", bleeding: "yes", birth_place_planned: "public" } }]), { benefit_registered: "yes", birth_place_planned: "public" });
  assert.deepEqual(carriedAnswers(anc, []), {});
  // Td: only the second dose or booster carries; after the first dose the next visit asks again.
  assert.deepEqual(carriedAnswers(anc, [{ visit_day: 1, values: { td_dose: "td1" } }]), {});
  assert.deepEqual(carriedAnswers(anc, [{ visit_day: 1, values: { td_dose: "td1" } }, { visit_day: 2, values: { td_dose: "td2_or_booster" } }]), { td_dose: "td2_or_booster" });
});
