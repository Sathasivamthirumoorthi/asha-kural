// Run: node --test "frontend/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { cellText, fillVisitPdf, rowLines } from "../src/pdf_fill.js";

const require = createRequire(import.meta.url);
const PDFLib = require("../vendor/pdf-lib.min.js");
const read = (p) => readFileSync(new URL(p, import.meta.url));
const template = JSON.parse(read("../assets/hbnc_home_visit.v1.json"));
const field = (key) => template.sections.flatMap((s) => s.fields).find((f) => f.key === key);

test("cell text: Y / N / ? / blank, units, dates", () => {
  assert.equal(cellText(field("baby_bcg"), "yes"), "Y");
  assert.equal(cellText(field("baby_bcg"), "no"), "N");
  assert.equal(cellText(field("baby_bcg"), "unknown"), "?");
  assert.equal(cellText(field("baby_bcg"), null), "");
  assert.equal(cellText(field("baby_weight_kg"), 2.5), "2.5kg");
  assert.equal(cellText(field("baby_temp_f"), 98.4), "98.4°F");
  assert.equal(cellText(field("baby_weight_kg"), "unknown"), "?");
  assert.equal(cellText(field("visit_date"), "2026-11-28"), "28/11");
});

test("rows: shared rows, E7 breath count, referral details split out", () => {
  const v = { baby_alive: "no", baby_death_date: "2026-11-22", baby_death_place: "Home", breath_count_per_min: 66, sepsis_fast_breathing: "yes", baby_referred: "yes", baby_referral_reason: "Low weight", baby_referral_place: "SNCU", visit_date: "2026-11-28" };
  assert.deepEqual(rowLines(template, "A1", v), ["N", "22/11", "Home"]);
  assert.deepEqual(rowLines(template, "E7", { ...v, baby_alive: "yes" }), ["Y", "66/min"]);
  assert.deepEqual(rowLines(template, "E7", v), ["N/A"]); // baby not alive: not applicable
  assert.deepEqual(rowLines(template, "D1", v, { detail: false }), ["Y"]);
  assert.deepEqual(rowLines(template, "D1", v, { detail: true }), ["Low weight", "SNCU"]);
  assert.deepEqual(rowLines(template, "date", v), ["28/11"]);
  assert.deepEqual(rowLines(template, "E_date", v), ["28/11"]);
});

test("layout covers every 1c form row the template uses", () => {
  const rows = new Set(Object.values(template.pdf_layout.visit_pages).flatMap((p) => Object.keys(p.rows)));
  for (const s of template.sections) {
    for (const f of s.fields) {
      if (f.form_row && !f.form_row.startsWith("Date")) assert.ok(rows.has(f.form_row), `${f.key} -> ${f.form_row}`);
    }
  }
});

test("fills the full 7-page form (1a + blank 1b + 1c) for a series of visits", async () => {
  const blankPdf = new Uint8Array(read("../assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf"));
  const b = { mother_name: "Test", village: "Pudur", delivery_date: "2026-11-22", baby_sex: "female", delivery_mode: "normal", still_birth: false, birth_registration: true };
  const visits = [3, 7].map((d) => ({ visit_day: d, confirmed_at: `2026-11-2${d}T10:00:00Z`, values: { baby_alive: "yes", baby_weight_kg: 2.5 + d / 100 } }));
  const bytes = await fillVisitPdf({ PDFLib, template, beneficiary: b, visits, blankPdf });
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 7); // whole form set, same order as the paper
  assert.match(doc.getTitle(), /synthetic/);
});
