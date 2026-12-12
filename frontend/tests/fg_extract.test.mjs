// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cueSaid, isEnglish, parseCalls, promptMessages, readOutput } from "../src/fg_extract.js";

const anc = JSON.parse(readFileSync(new URL("../assets/anc_home_visit.v1.json", import.meta.url), "utf8"));
const tools = JSON.parse(readFileSync(new URL("../assets/fg_anc_tools.json", import.meta.url), "utf8"));
const section = (id) => anc.sections.find((s) => s.id === id).fields.filter((f) => !f.worker_only && !f.auto);
const call = (name, body) => `<start_function_call>call:${name}{${body}}<end_function_call><start_function_response>`;
const E = "<escape>";

test("model output: strings, numbers, empty call", () => {
  assert.deepEqual(parseCalls(call("record_checkup_results", "bp_diastolic:80,bp_systolic:120,weight_kg:45.5")), { bp_diastolic: "80", bp_systolic: "120", weight_kg: "45.5" });
  assert.deepEqual(parseCalls(call("record_danger_signs", `fits:${E}yes${E},swelling:${E}no${E}`)), { fits: "yes", swelling: "no" });
  assert.deepEqual(parseCalls(call("record_pregnancy_care", "")), {});
});

test("guard: a value is kept only when its field was named", () => {
  // Real outputs of the fine-tuned model (bench ANC-045, ANC-046): made-up checkup / TT dropped.
  const a = readOutput(call("record_pregnancy_care", `anc_checkup_done:${E}yes${E},calcium_daily:${E}no${E},meals_per_day:5,td_dose:${E}td1${E}`), section("A"),
    "she eats 5 meals a day, her mother-in-law was also there, she is not taking calcium tablets");
  assert.deepEqual(a.values, { calcium_daily: "no", meals_per_day: 5 });
  assert.equal(a.dropped.length, 2);
  // Diastolic is named through "BP 120 by 80".
  const c = readOutput(call("record_checkup_results", "bp_diastolic:80,bp_systolic:120"), section("C"), "her BP is 120 by 80");
  assert.deepEqual(c.values, { bp_diastolic: 80, bp_systolic: 120 });
  // Not one of the choices, out of range: dropped.
  const bad = readOutput(call("record_checkup_results", "bp_systolic:900"), section("C"), "BP 900");
  assert.deepEqual(bad.values, {});
});

test("place of delivery is named by its options; TT by its own words only", () => {
  const e = section("E").find((f) => f.key === "birth_place_planned");
  assert.ok(cueSaid(e, "she will go to the private hospital", section("E")));
  const td = section("A").find((f) => f.key === "td_dose");
  assert.ok(!cueSaid(td, "she is not taking calcium", section("A")));
  assert.ok(cueSaid(td, "first TT injection given", section("A")));
  // Tamil cue words keep their vowel signs.
  assert.ok(cueSaid(section("B").find((f) => f.key === "fever"), "மூணு நாளா காய்ச்சல்", section("B")));
});

test("English detection; prompt matches training", () => {
  assert.ok(isEnglish("She has fever since 2 days"));
  assert.ok(!isEnglish("காய்ச்சல் இருக்கு"));
  assert.ok(!isEnglish("fever இருக்கு swelling இல்ல"));
  const m = promptMessages(tools, "BP 120 by 80");
  assert.equal(m[0].content, "You are a model that can do function calling with the following functions");
  assert.equal(m[1].content, 'The health worker said this during a pregnancy home visit. Record only what was said: "BP 120 by 80"');
});

test("Tamil (run 2): yes/no kept, numbers left to the rules, stomach words name abdominal pain", () => {
  // Bench ANC-019: "வயிறு ரொம்ப வலிக்குது" (stomach hurts a lot) is abdominal pain.
  const b = readOutput(call("record_danger_signs", `abdominal_pain:${E}yes${E},fever:${E}no${E}`), section("B"), "காய்ச்சல் இல்ல வயிறு ரொம்ப வலிக்குது");
  assert.deepEqual(b.values, { abdominal_pain: "yes", fever: "no" });
  // Bench ANC-079: Hb "ஒன்பது புள்ளி அஞ்சு" (9.5) read as 11.5: numbers from Tamil text are dropped.
  const c = readOutput(call("record_checkup_results", "hb_g_dl:11.5,bp_systolic:140"), section("C"), "பிபி 140 by 90 ஹீமோகுளோபின் ஒன்பது புள்ளி அஞ்சு");
  assert.deepEqual(c.values, {});
  assert.ok(c.dropped.every((d) => d.includes("number in Tamil")));
  // Tanglish counts as Tamil too; English numbers stay.
  assert.deepEqual(readOutput(call("record_checkup_results", "bp_systolic:120"), section("C"), "BP 120 irukku").values, {});
  assert.deepEqual(readOutput(call("record_checkup_results", "bp_systolic:120"), section("C"), "her BP is 120 by 80").values, { bp_systolic: 120 });
});
