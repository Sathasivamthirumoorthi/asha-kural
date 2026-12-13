// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANNEX_1A } from "../src/beneficiary.js";
import { parseCard, toCard } from "../src/card_voice.js";

const template = JSON.parse(readFileSync(new URL("../assets/hbnc_home_visit.v1.json", import.meta.url), "utf8"));
const FIELDS = template.card_voice.fields;
const TODAY = "2026-11-29";
const parse = (s) => parseCard(s, FIELDS, TODAY).values;

test("card voice fields and option values match the Annexure 1a card", () => {
  const card = Object.fromEntries(ANNEX_1A.map((f) => [f.key, f]));
  for (const f of FIELDS) {
    assert.ok(card[f.key], `${f.key} is not on the card`);
    if (f.type === "choice") assert.deepEqual(f.options.map((o) => o.value).sort(), card[f.key].options.map((o) => o.value).sort(), f.key);
  }
  // Area fields carry over from the last card; they are never spoken.
  for (const k of ["asha_name", "sub_center", "block"]) assert.ok(!FIELDS.some((f) => f.key === k));
});

test("Tamil: a home birth today, said the way an ASHA would", () => {
  const v = parse("அம்மா பெயர் கலா, இன்னைக்கு காலையில வீட்டுலயே சுகப்பிரசவம், பெண் குழந்தை, எடை இரண்டரை கிலோ, அரை மணி நேரத்துல தாய்ப்பால் கொடுத்தாங்க");
  assert.equal(v.mother_name, "கலா");
  assert.equal(v.delivery_date, TODAY);
  assert.equal(v.delivery_place, "home");
  assert.equal(v.delivery_mode, "normal");
  assert.equal(v.baby_sex, "female");
  assert.equal(v.birth_weight_g, 2500);
  assert.equal(v.breastfeeding_started, "lt_1h");
});

test("Tamil: hospital, Caesarean, days ago, husband and village", () => {
  const v = parse("ரெண்டு நாள் முன்னாடி கவர்மெண்ட் ஆஸ்பத்திரியில ஆபரேஷன் பண்ணி ஆண் குழந்தை பிறந்தது. கணவர் பெயர் ராஜு. ஊர் புதூர். எடை 2800 கிராம்");
  assert.equal(v.delivery_date, "2026-11-27");
  assert.equal(v.delivery_place, "public");
  assert.equal(v.delivery_mode, "c_section");
  assert.equal(v.baby_sex, "male");
  assert.equal(v.father_name, "ராஜு");
  assert.equal(v.village, "புதூர்");
  assert.equal(v.birth_weight_g, 2800);
});

test("English and code-mixed", () => {
  const v = parse("Mother's name is Kala Devi, delivered yesterday at a private hospital, normal delivery, baby boy, weight 3.1 kg, breastfed within one hour, birth registration not done");
  assert.equal(v.mother_name, "Kala Devi");
  assert.equal(v.delivery_date, "2026-11-28");
  assert.equal(v.delivery_place, "private");
  assert.equal(v.delivery_mode, "normal");
  assert.equal(v.baby_sex, "male");
  assert.equal(v.birth_weight_g, 3100);
  assert.equal(v.breastfeeding_started, "lt_1h");
  assert.equal(v.birth_registration, "no");
});

test("day of the month: 27ஆம் தேதி, 27th November; a future day means last month", () => {
  assert.equal(parse("27ஆம் தேதி பிரசவம்").delivery_date, "2026-11-27");
  assert.equal(parse("born on 27th November").delivery_date, "2026-11-27");
  assert.equal(parse("30ஆம் தேதி பிறந்தது").delivery_date, "2026-10-30"); // 30 Nov is tomorrow
  assert.equal(parse("நவம்பர் 3 பிரசவம்").delivery_date, "2026-11-03");
});

test("a date said about the discharge is not the delivery date", () => {
  const v = parse("அரசு மருத்துவமனையில் 25ஆம் தேதி பிரசவம், நேத்து டிஸ்சார்ஜ் ஆனாங்க");
  assert.equal(v.delivery_date, "2026-11-25");
  assert.equal(v.discharge_date_mother, undefined); // the LLM decides mother / baby
});

test("breastfeeding hours map to the form's boxes", () => {
  assert.equal(parse("தாய்ப்பால் உடனே கொடுத்தாங்க").breastfeeding_started, "lt_1h");
  assert.equal(parse("தாய்ப்பால் 3 மணி நேரம் கழித்து").breastfeeding_started, "1_4h");
  assert.equal(parse("breastfeeding started after 6 hours").breastfeeding_started, "4_24h");
  assert.equal(parse("தாய்ப்பால் மறுநாள் தான் கொடுத்தாங்க").breastfeeding_started, "gt_24h");
});

test("still birth and registration: only when said; don't know is not no", () => {
  assert.equal(parse("குழந்தை உயிரோடு பிறந்தது").still_birth, "no");
  assert.equal(parse("still birth").still_birth, "yes");
  assert.equal(parse("பிறப்பு பதிவு பண்ணிட்டோம்").birth_registration, "yes");
  assert.equal(parse("பிறப்பு பதிவு இன்னும் பண்ணல").birth_registration, "no");
  assert.equal(parse("பிறப்பு பதிவு தெரியாது").birth_registration, "unknown");
  const none = parse("அம்மா பெயர் கலா");
  for (const k of ["still_birth", "birth_registration", "delivery_place", "baby_sex", "birth_weight_g"]) assert.equal(none[k], undefined, k);
});

test("short cue words match whole words only: ஆண்டு (year) is not ஆண் (male)", () => {
  assert.equal(parse("இந்த ஆண்டு முதல் பிரசவம்").baby_sex, undefined);
  assert.equal(parse("ஆண் குழந்தை").baby_sex, "male");
});

test("the worker corrects herself: the last choice wins", () => {
  assert.equal(parse("பெண் குழந்தை இல்ல இல்ல ஆண் குழந்தை").baby_sex, "male");
});

test("toCard: yes/no become true/false; don't know and bad or future dates are not filled", () => {
  const r = toCard({ values: { still_birth: "no", birth_registration: "unknown", delivery_date: "2026-12-01", discharge_date_baby: "28/11", baby_sex: "female" }, snippets: {}, needs_review: ["baby_sex", "delivery_date"] }, TODAY);
  assert.deepEqual(r.values, { still_birth: false, baby_sex: "female" });
  assert.deepEqual(r.needs_review, ["baby_sex"]);
});

test("birth weight in kilos and grams ('1 kilo 900 gram' = 1900 g, was 1000)", () => {
  assert.equal(parse("எடை 1 கிலோ 900 கிராம்").birth_weight_g, 1900);
  assert.equal(parse("weight one kilo nine hundred grams").birth_weight_g, 1900);
  assert.equal(parse("எடை ரெண்டு கிலோ முன்னூறு").birth_weight_g, 2300);
});
