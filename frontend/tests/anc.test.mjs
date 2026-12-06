// ANC (pregnancy) form: schedule by week, card checks, template consistency.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANC_WINDOWS, actionableVisit, addDays, eddFrom, nextVisit, pregnancyWeek, visitPlan } from "../src/schedule.js";
import { ANC_CARD, cleanAncCard, validateAncCard } from "../src/anc.js";
import { checkDanger } from "../src/danger_rules.js";
import { validateValues } from "../src/validation.js";

const template = JSON.parse(readFileSync(new URL("../assets/anc_home_visit.v1.json", import.meta.url), "utf8"));
const today = "2026-12-07";
const woman = (weeks, extra = {}) => ({ program: "anc_home_visit", lmp_date: addDays(today, -weeks * 7), ...extra });

test("check-up windows match the template", () => {
  assert.deepEqual(ANC_WINDOWS, template.visit_windows.map(({ n, from_week, to_week }) => ({ n, from_week, to_week })));
});

test("weeks and EDD from the LMP", () => {
  assert.equal(pregnancyWeek(addDays(today, -66), today), 9);
  assert.equal(eddFrom("2026-01-01"), "2026-10-08");
});

test("ANC 1 is due at 9 weeks, overdue at 13 weeks if not done, nothing due in the gap once done", () => {
  assert.equal(actionableVisit(woman(9), [], today).day, 1);
  assert.deepEqual(actionableVisit(woman(13), [], today), { ...visitPlan(woman(13), [], today)[0], status: "overdue" });
  assert.equal(actionableVisit(woman(13), [1], today), null);
  assert.equal(nextVisit(woman(13), [1], today).day, 2);
});

test("a woman found late: the current window is due, earlier ones are missed", () => {
  const plan = visitPlan(woman(30), [], today);
  assert.deepEqual(plan.map((v) => v.status), ["missed", "missed", "due", "upcoming"]);
});

test("after 42 weeks nothing is due", () => {
  assert.equal(actionableVisit(woman(43), [1, 2, 3], today), null);
});

test("pregnancy card: LMP needed, not in the future, EDD worked out, first pregnancy has no past problem", () => {
  const c = cleanAncCard({ mother_name: " Deepa ", lmp_date: "2026-10-01", gravida: "g1", past_problem: true, age_years: "21" });
  assert.equal(c.mother_name, "Deepa");
  assert.equal(c.edd, "2027-07-08");
  assert.equal(c.past_problem, null);
  assert.equal(c.age_years, 21);
  assert.deepEqual(validateAncCard(c, today), {});
  assert.ok(validateAncCard(cleanAncCard({ mother_name: "X", lmp_date: "2027-01-01" }), today).lmp_date);
  assert.ok(validateAncCard(cleanAncCard({ mother_name: "X" }), today).lmp_date);
  assert.ok(validateAncCard(cleanAncCard({ mother_name: "X", lmp_date: "2026-10-01", age_years: "9" }), today).age_years);
});

test("card voice keys exist on the card", () => {
  const keys = new Set(ANC_CARD.map((f) => f.key));
  for (const f of template.card_voice.fields) assert.ok(keys.has(f.key), f.key);
});

test("danger rules point to real fields and fire on high BP and bleeding", () => {
  const fields = Object.fromEntries(template.sections.flatMap((s) => s.fields.map((f) => [f.key, f])));
  for (const r of template.danger_rules) assert.ok(fields[r.when.field], r.id);
  const { matches } = checkDanger(template, { bleeding: "yes", bp_systolic: 150, bp_diastolic: 80, hb_g_dl: 6.5 }, { visitDay: 2 });
  const ids = matches.map((m) => m.id);
  for (const id of ["anc_bleeding", "anc_bp_high_systolic", "anc_hb_severe", "anc_hb_low"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("anc_bp_high_diastolic"));
  assert.equal(matches[0].kind, "refer");
});

test("a choice outside the options is refused", () => {
  const fields = Object.fromEntries(template.sections.flatMap((s) => s.fields.map((f) => [f.key, f])));
  assert.deepEqual(validateValues({ td_dose: "td1" }, fields), {});
  assert.ok(validateValues({ td_dose: "td9" }, fields).td_dose);
});
