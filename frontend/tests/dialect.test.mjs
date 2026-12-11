// Kongu, Madurai and Tanglish lines (bench/dialect_*.json): every answer right, none invented.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseSection } from "../src/rules_parser.js";
import { isEnglish } from "../src/fg_extract.js";
import { sectionFields } from "../../bench/anc_tools.mjs";

for (const file of ["dialect_transcripts.json", "dialect_holdout.json"]) {
  const { items } = JSON.parse(readFileSync(new URL(`../../bench/${file}`, import.meta.url), "utf8"));
  test(`dialects: ${file}`, () => {
    for (const it of items) {
      const fields = sectionFields(it.section);
      const got = parseSection(it.transcript, fields).values;
      for (const f of fields) assert.equal(got[f.key] ?? null, it.expected[f.key] ?? null, `${it.id} ${f.key}: ${it.transcript}`);
    }
  });
}

test("Tanglish is not English for the offline AI; English still is", () => {
  assert.equal(isEnglish("kaichal illa, thalai vali irukku"), false);
  assert.equal(isEnglish("calcium tablet saapdala"), false);
  assert.equal(isEnglish("She has no fever, she fainted twice"), true);
  assert.equal(isEnglish("Her face is swollen and she is breathless"), true);
});
