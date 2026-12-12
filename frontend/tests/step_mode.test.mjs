// Step-by-step mode helpers (src/step_mode.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { audioFor, autoAdvance, firstOpenStep, pickVoice, setVisitMode, spokenQuestion, stepDanger, stepFields, stepIndex, visitMode } from "../src/step_mode.js";
import { checkDanger } from "../src/danger_rules.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../assets/${f}`, import.meta.url), "utf8"));
const HBNC = load("hbnc_home_visit.v1.json");
const ANC = load("anc_home_visit.v1.json");
const blank = (t) => Object.fromEntries(t.sections.flatMap((s) => s.fields.map((f) => [f.key, null])));

test("steps skip app-filled and worker-only questions (Section D, notes)", () => {
  for (const t of [HBNC, ANC]) {
    const keys = stepFields(t, blank(t)).map((f) => f.key);
    assert.ok(keys.length > 10);
    for (const k of ["visit_date", "asha_name", "worker_notes"]) assert.ok(!keys.includes(k), k);
    assert.ok(!keys.some((k) => /referr/.test(k)));
  }
});

test("steps follow the answers: death details appear only when the baby is not alive", () => {
  const v = blank(HBNC);
  const alive = stepFields(HBNC, { ...v, baby_alive: "yes" }).map((f) => f.key);
  const died = stepFields(HBNC, { ...v, baby_alive: "no" }).map((f) => f.key);
  assert.ok(!alive.includes("baby_death_date"));
  assert.ok(died.includes("baby_death_date"));
  assert.ok(died.length < alive.length); // baby questions drop out after a death
});

test("steps start at the first unanswered question and keep their place", () => {
  const v = { ...blank(ANC), anc_checkup_done: "yes", ifa_daily: "no" };
  const steps = stepFields(ANC, v);
  assert.equal(steps[firstOpenStep(steps, v)].key, "calcium_daily");
  assert.equal(steps[stepIndex(steps, v, "bleeding")].key, "bleeding");
  assert.equal(steps[stepIndex(steps, v, "gone_key")].key, "calcium_daily");
  const all = Object.fromEntries(steps.map((f) => [f.key, "unknown"]));
  assert.equal(firstOpenStep(steps, all), steps.length - 1);
});

test("a danger answer shows on its own step and stops the auto move", () => {
  const v = { ...blank(ANC), bleeding: "yes" };
  const result = checkDanger(ANC, v, { visitDay: 2 });
  const m = stepDanger(result, "bleeding");
  assert.equal(m.length, 1);
  assert.equal(m[0].kind, "refer");
  assert.deepEqual(stepDanger(result, "fits"), []);
  const field = stepFields(ANC, v).find((f) => f.key === "bleeding");
  assert.equal(autoAdvance(field, "yes", m), false);
  assert.equal(autoAdvance(field, "no", []), true);
  assert.equal(autoAdvance(field, null, []), false); // cleared: stay
  assert.equal(autoAdvance({ type: "number" }, 2.8, []), false); // typing: she taps Next
});

test("listen: recorded clip when listed, the question text otherwise", () => {
  const f = stepFields(HBNC, blank(HBNC)).find((x) => x.key === "baby_weight_kg");
  assert.match(spokenQuestion(f, "ta"), /kg/);
  assert.equal(spokenQuestion(f, "en").startsWith(f.label_en), true);
  const manifest = { hbnc_home_visit: { ta: { baby_alive: "hbnc/baby_alive.ta.mp3" } } };
  assert.equal(audioFor(manifest, "hbnc_home_visit", "baby_alive"), "assets/audio/hbnc/baby_alive.ta.mp3");
  assert.equal(audioFor(manifest, "hbnc_home_visit", "baby_bcg"), null);
  assert.equal(audioFor(null, "hbnc_home_visit", "baby_alive"), null);
  const voices = [{ lang: "en-IN" }, { lang: "ta_IN" }, { lang: "ta-IN", name: "x" }];
  assert.equal(pickVoice(voices, "ta-IN").name, "x");
  assert.equal(pickVoice([{ lang: "ta_IN" }], "ta-IN").lang, "ta_IN");
  assert.equal(pickVoice([{ lang: "en-US" }], "ta-IN"), null);
});

test("the mode is remembered; full form is the default", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(visitMode(storage), "form");
  setVisitMode("steps", storage);
  assert.equal(visitMode(storage), "steps");
  setVisitMode("anything", storage);
  assert.equal(visitMode(storage), "form");
  assert.equal(visitMode({ getItem: () => { throw new Error("blocked"); } }), "form");
});

test("after a newborn death the DPT 1 questions drop out too", () => {
  const v = { ...blank(HBNC), dpt1_received: "yes" };
  const alive = stepFields(HBNC, { ...v, baby_alive: "yes" }).map((f) => f.key);
  const died = stepFields(HBNC, { ...v, baby_alive: "no" }).map((f) => f.key);
  assert.ok(alive.includes("dpt1_received") && alive.includes("dpt1_age_days"));
  assert.ok(!died.includes("dpt1_received"));
  assert.ok(!died.includes("dpt1_age_days")); // even with a saved "yes" on its parent
});

test("baby moving is asked only from week 20 of pregnancy, and no alert before it", () => {
  const v = { ...blank(ANC), baby_moving: "no" };
  assert.ok(!stepFields(ANC, v, { week: 12 }).some((f) => f.key === "baby_moving"));
  assert.ok(stepFields(ANC, v, { week: 20 }).some((f) => f.key === "baby_moving"));
  assert.ok(stepFields(ANC, v).some((f) => f.key === "baby_moving")); // week unknown: still asked
  const ids = (r) => r.matches.map((m) => m.id);
  assert.ok(!ids(checkDanger(ANC, v, { visitDay: 1, week: 8 })).includes("anc_baby_not_moving"));
  assert.ok(ids(checkDanger(ANC, v, { visitDay: 3, week: 30 })).includes("anc_baby_not_moving"));
  assert.ok(!checkDanger(ANC, { ...v, baby_moving: null }, { visitDay: 1, week: 8 }).notChecked.some((n) => n.key === "baby_moving"));
});
