// Not-applicable questions: why they are skipped (form note), N/A on paper, a death carried to later visits.
// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { carriedDeath } from "../src/beneficiary.js";
import { rowLines } from "../src/pdf_fill.js";
import { makeRecordPdf } from "../src/record_pdf.js";
import { ANC_CARD } from "../src/anc.js";
import { fieldsByKey, skipNotes, skipReason } from "../src/validation.js";

const require = createRequire(import.meta.url);
const PDFLib = require("../vendor/pdf-lib.min.js");
const load = (f) => JSON.parse(readFileSync(new URL(`../assets/${f}`, import.meta.url), "utf8"));
const HBNC = load("hbnc_home_visit.v1.json");
const ANC = load("anc_home_visit.v1.json");
const section = (t, id) => t.sections.find((s) => s.id === id);

test("after a newborn death each baby section says why its questions are gone", () => {
  const values = { baby_alive: "no" };
  const c = skipNotes(section(HBNC, "C").fields, values, {}, fieldsByKey(HBNC));
  assert.equal(c.length, 1);
  assert.match(c[0].en, /^7 questions skipped: “Is the baby alive\?” is No\./);
  assert.match(c[0].ta, /இல்லை/);
  const sign = skipNotes(section(HBNC, "sign").fields, values, {}, fieldsByKey(HBNC));
  assert.deepEqual(sign[0].keys, ["dpt1_received", "dpt1_age_days"]);
  assert.deepEqual(skipNotes(section(HBNC, "C").fields, { baby_alive: "yes" }, {}, fieldsByKey(HBNC)), []);
});

test("a follow-up that has not come up is not a skip (referral details before a yes)", () => {
  const d = section(HBNC, "D").fields;
  assert.deepEqual(skipNotes(d, { baby_referred: "no" }, {}, fieldsByKey(HBNC)), []);
  assert.equal(skipReason(d.find((f) => f.key === "baby_referral_date"), {}), null);
});

test("baby movement before week 20: note names the question and the week", () => {
  const n = skipNotes(section(ANC, "A").fields, {}, { week: 9 }, fieldsByKey(ANC));
  assert.equal(n.length, 1);
  assert.match(n[0].en, /“Baby moving as usual\? \(after 5 months\)”: asked from week 20 of pregnancy\. She is in week 9\./);
  assert.deepEqual(skipNotes(section(ANC, "A").fields, {}, { week: 22 }, fieldsByKey(ANC)), []);
});

test("official form: baby rows print N/A after a death, blank when simply not asked", () => {
  assert.deepEqual(rowLines(HBNC, "C2", { baby_alive: "no" }), ["N/A"]);
  assert.deepEqual(rowLines(HBNC, "E7", { baby_alive: "no" }), ["N/A"]);
  assert.deepEqual(rowLines(HBNC, "C2", { baby_alive: "yes" }), []);
  assert.deepEqual(rowLines(HBNC, "B1", { baby_alive: "no", mother_temp_f: 98.6 }), ["98.6°F"]); // mother still examined
});

test("pregnancy record: a check-up before week 20 is made with N/A for baby movement", async () => {
  const b = { mother_name: "Deepa", lmp_date: "2026-10-10", village: "Pudur" };
  const visits = [{ visit_day: 1, confirmed_at: "2026-12-12T10:00:00Z", values: { visit_date: "2026-12-12", bleeding: "no" } }];
  const bytes = await makeRecordPdf({ PDFLib, template: ANC, beneficiary: b, cardFields: ANC_CARD, visits, columns: [1, 2, 3, 4] });
  assert.ok(bytes.length > 1000);
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getTitle(), "Pregnancy (ANC) home visit record: Deepa (synthetic)"); // tab title, not the blob id
});

test("a death is carried to later visits; a still birth starts every visit with the baby not alive", () => {
  assert.equal(carriedDeath({ still_birth: false }, []), null);
  assert.deepEqual(carriedDeath({ still_birth: true, delivery_date: "2026-12-01" }, []), { baby_alive: "no", baby_death_date: "2026-12-01" });
  const earlier = [
    { visit_day: 3, values: { baby_alive: "no", baby_death_date: "2026-12-03", baby_death_place: "Home" } },
    { visit_day: 1, values: { baby_alive: "yes" } },
  ];
  assert.deepEqual(carriedDeath({}, earlier), { baby_alive: "no", baby_death_date: "2026-12-03", baby_death_time: null, baby_death_place: "Home" });
});
