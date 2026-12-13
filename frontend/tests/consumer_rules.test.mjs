// PHC Register (demo consumer of the Visit Feed): mapping, its own checks, HMIS counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, check, hmisCounts, mapRow } from "../consumer/rules.js";

const ev = (values = {}, over = {}) => ({
  cursor: "x",
  type: over.corrects ? "visit.corrected" : "visit.created",
  visit: { id: over.id ?? "v1", template_id: "hbnc_home_visit", visit_day: 7, visit_date: "2026-12-12", confirmed_at: over.confirmed_at ?? "2026-12-12T10:00:00Z", asha_name: "Selvi", corrects: over.corrects ?? null, danger_matches: over.danger ?? [], values },
  beneficiary: { id: over.bid ?? "b1", mother_name: "Meena", village: "Kilnallur Pudur" },
});

test("an event fills the register's own columns", () => {
  const { row, filled } = mapRow(ev({ baby_weight_kg: 2.6, baby_temp_f: 98.4, baby_jaundice: "no", baby_bcg: "yes", baby_opv: "yes", baby_hepb: null, baby_referred: "no" }));
  assert.equal(row.mother, "Meena");
  assert.equal(row.visit_no, "Day 7");
  assert.equal(row.weight, 2.6);
  assert.equal(row.jaundice, "No");
  assert.equal(row.vaccines, "Yes / Yes / –");
  assert.equal(row.referred, "No");
  assert.equal(row.bp, null); // not a pregnancy visit
  assert.ok(filled >= 11);
});

test("PHC rules: low weight or a refer danger sign needs a referral", () => {
  assert.deepEqual(check(ev({ baby_weight_kg: 1.8, baby_referred: "no" })), { status: "rejected", reason: "Low weight: PHC needs a referral" });
  assert.equal(check(ev({ baby_weight_kg: 1.8, baby_referred: "yes" })).status, "accepted");
  assert.equal(check(ev({ baby_weight_kg: 2.6 }, { danger: [{ id: "baby_fever", kind: "refer" }] })).reason, "Danger sign: referral missing");
  assert.equal(check(ev({ baby_weight_kg: 2.6 }, { danger: [{ id: "baby_not_warm", kind: "advise" }] })).status, "accepted");
  assert.equal(check(ev({ baby_weight_kg: 2.6, mother_referred: "yes" }, { danger: [{ id: "mother_fits", kind: "refer" }] })).status, "accepted");
  // "unknown" weight is never treated as low
  assert.equal(check(ev({ baby_weight_kg: null })).status, "accepted");
});

test("a correction replaces the visit it corrects and is counted once", () => {
  const reg = {};
  apply(reg, ev({ baby_weight_kg: 1.8, baby_referred: "no" }, { id: "v1" }));
  const fixed = apply(reg, ev({ baby_weight_kg: 1.8, baby_referred: "yes" }, { id: "v2", corrects: "v1", confirmed_at: "2026-12-12T11:00:00Z" }));
  assert.deepEqual(Object.keys(reg), ["v2"]);
  assert.equal(fixed.status, "accepted");
  assert.equal(fixed.updated, true);
  const c = hmisCounts(reg, "2026-12");
  assert.equal(c.newborn_visits, 1);
  assert.equal(c.referrals, 1);
  assert.equal(c.low_weight_babies, 1);
});

test("HMIS counts only this month and one baby once for low weight", () => {
  const reg = {};
  apply(reg, ev({ baby_weight_kg: 2.2 }, { id: "a", bid: "b1" }));
  apply(reg, ev({ baby_weight_kg: 2.3 }, { id: "b", bid: "b1" }));
  reg.b.event.visit.visit_day = 14; // second visit of the same baby
  apply(reg, ev({ baby_weight_kg: 3.0 }, { id: "c", bid: "b2" }));
  apply(reg, ev({ baby_weight_kg: 1.5 }, { id: "old", bid: "b3" }));
  reg.old.event.visit.visit_date = "2026-11-30";
  const c = hmisCounts(reg, "2026-12");
  assert.equal(c.newborn_visits, 3);
  assert.equal(c.low_weight_babies, 1);
  assert.equal(c.anc_visits, 0);
});
