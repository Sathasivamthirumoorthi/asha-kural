// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeResults } from "../src/extract_client.js";

const fields = [
  { key: "w", type: "number" },
  { key: "j", type: "yes_no" },
  { key: "e", type: "yes_no" },
  { key: "t", type: "text" },
];
const rules = { values: { w: 2.5, j: null, e: "no", t: "rules text" }, snippets: { w: "எடை இரண்டரை", e: "இல்லை" }, needs_review: [] };

test("rules win for numbers and yes/no; LLM fills gaps; text prefers LLM", () => {
  const llm = { values: { w: 2, j: "yes", e: "yes", t: "llm text" }, snippets: { j: "மஞ்சள் இருக்கு" }, needs_review: [] };
  const m = mergeResults(rules, llm, fields);
  assert.deepEqual(m.values, { w: 2.5, j: "yes", e: "no", t: "llm text" });
  assert.equal(m.sources.j, "llm");
  assert.equal(m.snippets.j, "மஞ்சள் இருக்கு");
  assert.deepEqual(m.needs_review, ["j", "t"]); // every LLM answer is checked by the worker
});

test("an LLM-only number is kept but marked for review", () => {
  const m = mergeResults({ values: { w: null }, snippets: {}, needs_review: [] }, { values: { w: 3.1 }, snippets: {}, needs_review: [] }, fields);
  assert.equal(m.values.w, 3.1);
  assert.deepEqual(m.needs_review, ["w"]);
});

test("LLM doubts carry over; no LLM = rules only", () => {
  const m = mergeResults(rules, { values: { j: "no" }, snippets: {}, needs_review: ["j"] }, fields);
  assert.deepEqual(m.needs_review, ["j"]);
  const r = mergeResults(rules, null, fields);
  assert.equal(r.engine, "rules");
  assert.equal(r.values.j, null);
});
