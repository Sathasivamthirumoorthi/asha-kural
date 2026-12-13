// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { averageOf, breathText, fastBreathing, isRecount } from "../src/breath.js";
import { rowLines } from "../src/pdf_fill.js";

const template = JSON.parse(readFileSync(new URL("../assets/hbnc_home_visit.v1.json", import.meta.url), "utf8"));

test("E7 follows the form's 'more than 60'; exactly 60 waits for three counts", () => {
  assert.equal(fastBreathing(undefined), undefined); // no count: E7 asked as usual
  assert.equal(fastBreathing(null), undefined);
  assert.equal(fastBreathing(59), "no");
  assert.equal(fastBreathing(61), "yes");
  assert.equal(fastBreathing(60), null); // on the line: not answered yet
  assert.equal(fastBreathing(60, [60, 62]), null); // only two counts
});

test("three counts: the rounded average decides, by the same rule", () => {
  assert.equal(averageOf([61, 60, 62]), 61);
  assert.equal(fastBreathing(61, [61, 60, 62]), "yes");
  assert.equal(averageOf([58, 60, 61]), 60);
  assert.equal(fastBreathing(60, [58, 60, 61]), "no"); // average exactly 60: the form says "more than 60"
  assert.equal(fastBreathing(56, [55, 56, 57]), "no");
  // A new count typed or spoken after the three counts makes them stale.
  assert.equal(isRecount(60, [61, 62, 63]), false);
  assert.equal(fastBreathing(60, [61, 62, 63]), null);
});

test("PDF E7 shows the average with the three counts", () => {
  assert.equal(breathText(62), "62/min");
  assert.equal(breathText(60, [58, 60, 61]), "avg 60/min (58,60,61)");
  assert.deepEqual(rowLines(template, "E7", { baby_alive: "yes", sepsis_fast_breathing: "yes", breath_count_per_min: 61 }, { breathCounts: [61, 60, 62] }), ["Y", "avg 61/min (61,60,62)"]);
  assert.deepEqual(rowLines(template, "E7", { baby_alive: "yes", sepsis_fast_breathing: "no", breath_count_per_min: 60 }, { breathCounts: [58, 60, 61] }), ["N", "avg 60/min (58,60,61)"]);
});
