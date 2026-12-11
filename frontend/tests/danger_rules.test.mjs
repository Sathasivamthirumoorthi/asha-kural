// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkDanger } from "../src/danger_rules.js";

const template = JSON.parse(readFileSync(new URL("../assets/hbnc_home_visit.v1.json", import.meta.url), "utf8"));
const ids = (r) => r.matches.map((m) => m.id);
const nc = (r) => r.notChecked.map((n) => n.key);

test("low weight: both form rules, refer first, page 20", () => {
  const r = checkDanger(template, { baby_alive: "yes", baby_weight_kg: 1.7 }, { visitDay: 7 });
  assert.deepEqual(ids(r).slice(0, 2), ["baby_weight_very_low", "baby_weight_low"]);
  assert.equal(r.matches[0].kind, "refer");
  assert.equal(r.matches[0].page, 20);
  assert.match(r.matches[0].text, /less than 1.8kg/);
});

test("empty fields are 'not checked', never safe; don't know too", () => {
  const r = checkDanger(template, { baby_alive: "yes", baby_temp_f: "unknown" }, { visitDay: 3 });
  assert.equal(r.matches.length, 0);
  assert.ok(nc(r).includes("baby_weight_kg"));
  assert.ok(r.notChecked.find((n) => n.key === "baby_temp_f").unknown);
});

test("medicine wording is hidden on screen", () => {
  const r = checkDanger(template, { baby_alive: "yes", baby_temp_f: 100.2 }, { visitDay: 7 });
  const fever = r.matches.find((m) => m.id === "baby_fever");
  assert.ok(fever);
  assert.doesNotMatch(fever.text, /paracetamol/i);
  const m = checkDanger(template, { mother_temp_f: 103 }, { visitDay: 7 }).matches.find((x) => x.id === "mother_temp_high");
  assert.doesNotMatch(m.text, /paracetamol/i);
});

test("weight not gaining compares with the previous visit; first visit is not checked", () => {
  const prev = [{ visit_day: 3, values: { baby_weight_kg: 2.6 } }];
  assert.ok(ids(checkDanger(template, { baby_alive: "yes", baby_weight_kg: 2.5 }, { visitDay: 7, previousVisits: prev })).includes("baby_weight_not_gaining"));
  assert.ok(!ids(checkDanger(template, { baby_alive: "yes", baby_weight_kg: 2.7 }, { visitDay: 7, previousVisits: prev })).includes("baby_weight_not_gaining"));
  const first = checkDanger(template, { baby_alive: "yes", baby_weight_kg: 2.7 }, { visitDay: 1 });
  assert.ok(first.notChecked.some((n) => n.label_en.startsWith("Weight gain")));
});

test("jaundice: refer on day 1, since day 1, or after day 14; not on day 7 alone", () => {
  const j = { baby_alive: "yes", baby_jaundice: "yes" };
  assert.ok(ids(checkDanger(template, j, { visitDay: 1 })).includes("baby_jaundice"));
  assert.ok(!ids(checkDanger(template, j, { visitDay: 7 })).includes("baby_jaundice"));
  assert.ok(ids(checkDanger(template, j, { visitDay: 7, previousVisits: [{ visit_day: 1, values: { baby_jaundice: "yes" } }] })).includes("baby_jaundice"));
  assert.ok(ids(checkDanger(template, j, { visitDay: 21 })).includes("baby_jaundice"));
});

test("sepsis: two signs = refer, one = visit every day; signs 1-3 only when new", () => {
  const two = checkDanger(template, { baby_alive: "yes", sepsis_chest_indrawing: "yes", sepsis_umbilical_pus: "yes" }, { visitDay: 7 });
  const s2 = two.matches.find((m) => m.id === "sepsis");
  assert.equal(s2.kind, "refer");
  assert.doesNotMatch(s2.text, /cotrimoxazole/i);
  const one = checkDanger(template, { baby_alive: "yes", sepsis_umbilical_pus: "yes" }, { visitDay: 7 });
  assert.equal(one.matches.find((m) => m.id === "sepsis").kind, "watch");
  // Limbs limp was already present last visit: does not count again.
  const old = checkDanger(template, { baby_alive: "yes", sepsis_limbs_limp: "yes", sepsis_umbilical_pus: "yes" }, { visitDay: 7, previousVisits: [{ visit_day: 3, values: { sepsis_limbs_limp: "yes" } }] });
  assert.equal(old.matches.find((m) => m.id === "sepsis").kind, "watch");
});

test("newborn death: record text, baby questions not asked or flagged", () => {
  const r = checkDanger(template, { baby_alive: "no", mother_temp_f: 98.6 }, { visitDay: 3 });
  assert.deepEqual(ids(r), ["baby_not_alive"]);
  assert.ok(!nc(r).includes("baby_weight_kg"));
  assert.ok(!nc(r).includes("sepsis_umbilical_pus"));
  assert.ok(nc(r).includes("mother_pads_per_day")); // mother questions still count
});

test("Section D is never touched", () => {
  const r = checkDanger(template, { baby_alive: "yes", baby_weight_kg: 1.5 }, { visitDay: 7 });
  for (const m of r.matches) for (const f of m.fields) assert.ok(!f.includes("referr"));
});

test("BP 140/90: one refer message naming both fields, not two", async () => {
  const { readFileSync } = await import("node:fs");
  const anc = JSON.parse(readFileSync(new URL("../assets/anc_home_visit.v1.json", import.meta.url), "utf8"));
  const { checkDanger: check } = await import("../src/danger_rules.js");
  const bp = check(anc, { bp_systolic: 150, bp_diastolic: 100 }, { visitDay: 2 }).matches.filter((m) => /140\/90/.test(m.text));
  assert.equal(bp.length, 1);
  assert.deepEqual(bp[0].fields.sort(), ["bp_diastolic", "bp_systolic"]);
});
