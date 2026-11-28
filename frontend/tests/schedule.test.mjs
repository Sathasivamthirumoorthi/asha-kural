// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";
import { actionableVisit, babyDay, dateForDay, nextVisit, scheduledDays, visitPlan } from "../src/schedule.js";

const home = { delivery_date: "2026-11-28", delivery_place: "home", delivery_mode: "normal" };
const inst = { delivery_date: "2026-11-26", delivery_place: "public", delivery_mode: "normal" };
const csec = { delivery_date: "2026-11-22", delivery_place: "public", delivery_mode: "c_section" };

test("day of birth is day 1", () => {
  assert.equal(babyDay("2026-11-28", "2026-11-28"), 1);
  assert.equal(babyDay("2026-11-26", "2026-11-28"), 3);
  assert.equal(babyDay("2026-11-30", "2026-12-06"), 7); // across a month end
  assert.equal(dateForDay("2026-11-28", 7), "2026-12-04");
});

test("schedule depends on place and mode of delivery", () => {
  assert.deepEqual(scheduledDays(home), [1, 3, 7, 14, 21, 28, 42]);
  assert.deepEqual(scheduledDays(inst), [3, 7, 14, 21, 28, 42]);
  assert.deepEqual(scheduledDays(csec), [7, 14, 21, 28, 42]);
});

test("due today", () => {
  assert.equal(actionableVisit(home, [], "2026-11-28").day, 1);
  assert.equal(actionableVisit(inst, [], "2026-11-28").day, 3);
  assert.equal(actionableVisit(csec, [], "2026-11-28").day, 7);
});

test("done visit is not due; next visit is shown", () => {
  assert.equal(actionableVisit(inst, [3], "2026-11-28"), null);
  assert.deepEqual(nextVisit(inst, [3], "2026-11-28"), { day: 7, date: "2026-12-02", status: "upcoming" });
});

test("between visits: latest missed day is overdue, older ones missed", () => {
  // home baby on day 10: day 7 overdue, days 1 and 3 missed
  const plan = visitPlan(home, [], "2026-12-07");
  const by = Object.fromEntries(plan.map((v) => [v.day, v.status]));
  assert.equal(by[1], "missed");
  assert.equal(by[3], "missed");
  assert.equal(by[7], "overdue");
  assert.equal(by[14], "upcoming");
  assert.equal(actionableVisit(home, [1, 3], "2026-12-07").day, 7);
});

test("series ends after day 42 (+ one week grace)", () => {
  assert.equal(actionableVisit(home, [], "2027-01-12").day, 42); // day 46
  assert.equal(actionableVisit(home, [], "2027-01-20"), null); // day 54
  assert.equal(nextVisit(home, [1, 3, 7, 14, 21, 28, 42], "2027-01-09"), null);
});
