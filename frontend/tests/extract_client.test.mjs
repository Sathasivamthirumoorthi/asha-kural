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

// ---- offline AI (FunctionGemma) gating: online must stay exactly as before
import { extractSection } from "../src/extract_client.js";

function withEnv({ online, fgOn }, fn) {
  const saved = { nav: Object.getOwnPropertyDescriptor(globalThis, "navigator"), ls: globalThis.localStorage, fetch: globalThis.fetch };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: online }, configurable: true, writable: true });
  globalThis.localStorage = { getItem: (k) => (k === "asha-kural-fg-on" && fgOn ? "1" : null), setItem() {} };
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    return { ok: true, json: async () => ({ values: { fever: "yes" }, snippets: {}, needs_review: [], model: "server-llm" }) };
  };
  return fn(calls).finally(() => {
    if (saved.nav) Object.defineProperty(globalThis, "navigator", saved.nav);
    globalThis.localStorage = saved.ls;
    globalThis.fetch = saved.fetch;
  });
}
const ancFields = [{ key: "fits", type: "yes_no", voice_cues: ["fits"] }, { key: "fever", type: "yes_no", voice_cues: ["fever"] }];

test("online + offline AI on: the server fills the gaps, as before", () =>
  withEnv({ online: true, fgOn: true }, async (calls) => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "anc_home_visit" }).final;
    assert.deepEqual(calls, ["/api/extract"]);
    assert.equal(r.engine, "rules+llm");
    assert.deepEqual(r.values, { fits: "no", fever: "yes" });
  }));

test("offline + offline AI on: no server call; if the AI cannot run, the rules stay", () =>
  withEnv({ online: false, fgOn: true }, async (calls) => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "anc_home_visit" }).final;
    assert.ok(!calls.includes("/api/extract"));
    assert.deepEqual(r.values, { fits: "no", fever: null });
    assert.match(r.fallback, /^offline/);
  }));

test("newborn (HBNC) form never uses the offline AI", () =>
  withEnv({ online: false, fgOn: true }, async (calls) => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(calls.length, 0);
    assert.equal(r.fallback, "offline");
  }));

test("offline AI, Tamil speech: the rules read her Tamil; English is asked only when they left gaps", () =>
  withEnv({ online: false, fgOn: true }, async () => {
    const tamil = [{ key: "fits", type: "yes_no", voice_cues: ["fits", "வலிப்பு"] }, { key: "fever", type: "yes_no", voice_cues: ["fever", "காய்ச்சல்"] }];
    let asked = 0;
    const english = async () => (asked++, "no fits, she has fever");
    // Gap (fever) left: the English is asked for, the Tamil rule answer stays.
    const r = await extractSection("B", "வலிப்பு இல்ல", tamil, { templateId: "anc_home_visit", english }).final;
    assert.equal(asked, 1);
    assert.equal(r.values.fits, "no");
    // No gap: no second Whisper pass.
    await extractSection("B", "வலிப்பு இல்ல காய்ச்சல் இல்ல", tamil, { templateId: "anc_home_visit", english }).final;
    assert.equal(asked, 1);
    // Tamil and no English (edited text, or turbo): the AI is skipped, the rules stay.
    const r2 = await extractSection("B", "வலிப்பு இல்ல", tamil, { templateId: "anc_home_visit" }).final;
    assert.equal(r2.values.fits, "no");
    assert.equal(r2.fallback, "offline; functiongemma: no English text");
  }));
