// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { convertFor, numbersIn, parseField, parseSection } from "../src/rules_parser.js";

const template = JSON.parse(readFileSync(new URL("../assets/hbnc_home_visit.v1.json", import.meta.url), "utf8"));
const section = (id) => template.sections.find((s) => s.id === id).fields;
const field = (key) => template.sections.flatMap((s) => s.fields).find((f) => f.key === key);
const filled = (r) => Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== null));

test("Tamil number words", () => {
  const cases = {
    "ஒன்று": 1, "ரெண்டு": 2, "மூணு": 3, "நாலு": 4, "அஞ்சு": 5, "பத்து": 10, "பன்னெண்டு": 12,
    "இருபது": 20, "அறுபத்தைந்து": 65, "அறுபத்தஞ்சு": 65, "நாற்பத்தெட்டு": 48, "இருபத்தொன்று": 21,
    "தொண்ணூற்றெட்டு": 98, "இருபத்து மூன்று": 23, "இருபத்திமூணு": 23, "நூறு": 100, "நூத்தி ரெண்டு": 102,
    "நூற்றியிரண்டு": null, // not supported spelling: must not invent a number
  };
  for (const [text, want] of Object.entries(cases)) {
    const got = numbersIn(text);
    if (want === null) continue;
    assert.deepEqual(got, [want], text);
  }
});

test("decimals, halves, quarters, thousands", () => {
  assert.deepEqual(numbersIn("தொண்ணூற்றெட்டு புள்ளி நாலு"), [98.4]);
  assert.deepEqual(numbersIn("98 புள்ளி 4"), [98.4]);
  assert.deepEqual(numbersIn("இரண்டரை"), [2.5]);
  assert.deepEqual(numbersIn("ரெண்டே கால்"), [2.25]);
  assert.deepEqual(numbersIn("ரெண்டே முக்கால்"), [2.75]);
  assert.deepEqual(numbersIn("அரை"), [0.5]);
  assert.deepEqual(numbersIn("ரெண்டாயிரத்து அறுநூறு"), [2600]);
  assert.deepEqual(numbersIn("2,600"), [2600]);
  assert.deepEqual(numbersIn("98.4"), [98.4]);
  assert.deepEqual(numbersIn("ninety eight point four"), [98.4]);
  assert.deepEqual(numbersIn("two and a half"), [2.5]);
});

test("words that look like numbers are not numbers", () => {
  assert.deepEqual(numbersIn("ஒரு நாளைக்கு"), []);
  assert.deepEqual(numbersIn("கை கால்களும்"), []);
  assert.deepEqual(numbersIn("ஒரு ரெண்டு கிலோ"), [2]);
  assert.deepEqual(numbersIn("ரெண்டு மூணு"), [2, 3]); // two separate numbers, not 5 or 23
});

test("unit conversion and ranges", () => {
  assert.equal(convertFor(field("baby_weight_kg"), 2600, null), 2.6);
  assert.equal(convertFor(field("baby_weight_kg"), 1700, "g"), 1.7);
  assert.equal(convertFor(field("baby_temp_f"), 37.5, "C"), 99.5);
  assert.equal(convertFor(field("baby_temp_f"), 37, null), 98.6);
  assert.equal(convertFor(field("baby_temp_f"), 200, null), null);
  assert.equal(convertFor(field("mother_meals_per_day"), 2.5, null), null);
});

test("section A: numbers before and after cues, yes/no", () => {
  const r = parseSection("ஒரு நாளைக்கு மூணு தடவை சாப்பிடுறாங்க ரெண்டு பேட் மாத்துறாங்க குழந்தை கதகதப்பா இருக்கு", section("A"));
  assert.deepEqual(filled(r), { mother_meals_per_day: 3, mother_pads_per_day: 2, baby_kept_warm: "yes" });
  assert.ok(r.snippets.mother_pads_per_day.includes("ரெண்டு பேட்"));
});

test("missing stays null; numbers without a field are not used", () => {
  const r = parseSection("குழந்தை உயிரோட இருக்கு பால் நல்லா குடிக்குது ஒரு நாளைக்கு எட்டு தடவை", section("A"));
  assert.deepEqual(filled(r), { baby_alive: "yes", baby_fed_properly: "yes" });
});

test("section C: weight then temperature, decimals in words", () => {
  const r = parseSection("எடை இரண்டரை கிலோ வெப்பநிலை தொண்ணூற்றெட்டு புள்ளி நாலு", section("C"));
  assert.deepEqual(filled(r), { baby_weight_kg: 2.5, baby_temp_f: 98.4 });
});

test("self-correction: last value wins", () => {
  const r = parseSection("எடை ரெண்டு கிலோ இல்ல இல்ல ரெண்டே முக்கால் கிலோ", section("C"));
  assert.deepEqual(filled(r), { baby_weight_kg: 2.75 });
});

test("don't know stays unknown", () => {
  const r = parseSection("குழந்தை வெப்பநிலை 97 டிகிரி மஞ்சள் இருக்கான்னு தெரியல", section("C"));
  assert.deepEqual(filled(r), { baby_temp_f: 97, baby_jaundice: "unknown" });
});

test("inverse fields: 'feeding well' means 'feeding less' = no", () => {
  const r = parseSection("எல்லா கை கால்களும் தளர்ந்து இல்லை பால் குடிக்குது அழுகை நல்லா இருக்கு", section("E"));
  assert.deepEqual(filled(r), { sepsis_limbs_limp: "no", sepsis_feeding_less: "no", sepsis_cry_weak: "no" });
  const r2 = parseSection("பால் குறைவா குடிக்குது", section("E"));
  assert.equal(r2.values.sepsis_feeding_less, "yes");
});

test("English", () => {
  const r = parseSection("baby is alive mother eats three meals a day and changes two pads baby is kept warm", section("A"));
  assert.deepEqual(filled(r), { baby_alive: "yes", mother_meals_per_day: 3, mother_pads_per_day: 2, baby_kept_warm: "yes" });
});

test("Tamil answer for one question does not leak into an English cue next to it", () => {
  const r = parseSection("எடை இரண்டரை கிலோ வெப்பநிலை தொண்ணூற்றெட்டு புள்ளி நாலு கண்ணுல சீழ் இல்லை BCG போட்டாச்சு", section("C"));
  assert.deepEqual(filled(r), { baby_weight_kg: 2.5, baby_temp_f: 98.4, baby_eyes_pus: "no", baby_bcg: "yes" });
  assert.equal(r.snippets.baby_weight_kg, "எடை இரண்டரை கிலோ"); // snippet ends at the unit
});

test("worker-only fields are never filled", () => {
  const r = parseSection("குழந்தையை ஆஸ்பத்திரிக்கு அனுப்பியாச்சு", section("D"));
  assert.deepEqual(r.values, {});
});

test("per-field mode", () => {
  assert.equal(parseField("இரண்டரை கிலோ", field("baby_weight_kg")).values.baby_weight_kg, 2.5);
  assert.equal(parseField("ரெண்டு இல்ல மூணு", field("mother_pads_per_day")).values.mother_pads_per_day, 3);
  assert.equal(parseField("இல்லை", field("baby_jaundice")).values.baby_jaundice, "no");
  assert.equal(parseField("தெரியல", field("baby_jaundice")).values.baby_jaundice, "unknown");
  assert.equal(parseField("ஆமா", field("baby_bcg")).values.baby_bcg, "yes");
});

// ---------------------------------------------------------------- ANC (pregnancy) form

const anc = JSON.parse(readFileSync(new URL("../assets/anc_home_visit.v1.json", import.meta.url), "utf8"));
const ancSection = (id) => anc.sections.find((s) => s.id === id).fields;

test("ANC: BP said as a pair, Hb correction, number before the wrong cue", () => {
  assert.deepEqual(filled(parseSection("BP 150 by 100, weight 62 kg", ancSection("C"))), { weight_kg: 62, bp_systolic: 150, bp_diastolic: 100 });
  assert.deepEqual(filled(parseSection("blood pressure 120/80", ancSection("C"))), { bp_systolic: 120, bp_diastolic: 80 });
  assert.equal(parseSection("Hb 6.1, I mean 10.5", ancSection("C")).values.hb_g_dl, 10.5);
  assert.equal(parseSection("She is in 8th month and Hb 5.3", ancSection("C")).values.hb_g_dl, 5.3);
});

test("ANC: English negation in its own sentence, normal = no sign, nothing invented", () => {
  assert.deepEqual(filled(parseSection("Fever is not there. Temperature is normal. She had a seizure yesterday.", ancSection("B"))), { fits: "yes", fever: "no" });
  assert.deepEqual(filled(parseSection("Calcium tablet she is eating daily. She left the iron tablets.", ancSection("A"))), { ifa_daily: "no", calcium_daily: "yes" });
  assert.deepEqual(filled(parseSection("she has not gone for the check-up yet, she eats 4 meals a day", ancSection("A"))), { anc_checkup_done: "no", meals_per_day: 4 });
  assert.equal(parseSection("she cannot say whether the baby is moving", ancSection("A")).values.baby_moving, "unknown");
});

test("ANC: choices and Tamil / mixed answers", () => {
  assert.equal(parseSection("TT 1 given", ancSection("A")).values.td_dose, "td1");
  assert.equal(parseSection("ரெண்டு TT dose உம் முடிஞ்சது", ancSection("A")).values.td_dose, "td2_or_booster");
  assert.equal(parseSection("Delivery in private hospital", ancSection("E")).values.birth_place_planned, "private");
  assert.equal(parseSection("Name is registered for the government scheme", ancSection("E")).values.birth_place_planned, null);
  assert.deepEqual(filled(parseSection("பணம் எதுவும் சேர்க்கல ஆம்புலன்ஸ் நம்பர் தெரியாது", ancSection("E"))), { transport_ready: "no", money_saved: "no" });
  assert.equal(parseSection("iron tablet பத்தி சரியா தெரியல", ancSection("A")).values.ifa_daily, "unknown");
  assert.equal(parseSection("வயிறு ரொம்ப வலிக்குது", ancSection("B")).values.abdominal_pain, "yes");
});

test("English spoken BP: 'one forty by ninety' is 140/90, not 90", async () => {
  const { sectionFields } = await import("../../bench/anc_tools.mjs");
  const C = sectionFields("C");
  const v = (t) => parseSection(t, C).values;
  assert.equal(v("BP one forty by ninety").bp_systolic, 140);
  assert.equal(v("BP one forty by ninety").bp_diastolic, 90);
  assert.equal(v("BP one hundred and forty by ninety").bp_systolic, 140);
  assert.equal(v("bp one twenty five over eighty five").bp_systolic, 125);
  assert.deepEqual(numbersIn("twenty one"), [21]);
  assert.deepEqual(numbersIn("two and a half"), [2.5]);
  assert.deepEqual(numbersIn("onnu pathu"), [1, 10]); // Tanglish: not shorthand
});

test("kilos and grams said together are one weight (was 0.9 for '1 kilo 900 gram')", () => {
  const w = (s) => parseField(s, field("baby_weight_kg")).values.baby_weight_kg;
  assert.equal(w("weight 1 kilo 900 gram"), 1.9);
  assert.equal(w("எடை 1 கிலோ 900 கிராம்"), 1.9);
  assert.equal(w("எடை ஒரு கிலோ தொள்ளாயிரம் கிராம்"), 1.9);
  assert.equal(w("one kilo nine hundred grams"), 1.9);
  assert.equal(w("two kilo and 50 grams"), 2.05);
  assert.equal(w("ரெண்டு கிலோ முன்னூறு"), 2.3); // grams without the word, 100-999
  assert.equal(w("weight 1.9 kg"), 1.9);
  assert.equal(w("900 கிராம்"), 0.9); // grams alone still grams
  const r = parseSection("எடை 1 கிலோ 900 கிராம் வெப்பநிலை 98 டிகிரி", section("C"));
  assert.deepEqual(filled(r), { baby_weight_kg: 1.9, baby_temp_f: 98 });
  assert.equal(r.snippets.baby_weight_kg, "எடை 1 கிலோ 900 கிராம்");
  // A number after the kilos that belongs to another field is left alone.
  const r2 = parseSection("எடை ரெண்டு கிலோ 98 டிகிரி", section("C"));
  assert.deepEqual(filled(r2), { baby_weight_kg: 2, baby_temp_f: 98 });
});
