// Score the rules parser on dialect lines: node bench/dialect_eval.mjs [--show]
import { readFileSync } from "node:fs";
import { parseSection } from "../frontend/src/rules_parser.js";
import { sectionFields } from "./anc_tools.mjs";
const { items } = JSON.parse(readFileSync(new URL(process.argv.includes("--holdout") ? "./dialect_holdout.json" : "./dialect_transcripts.json", import.meta.url), "utf8"));
const by = {};
for (const it of items) {
  const fields = sectionFields(it.section);
  const got = parseSection(it.transcript, fields).values;
  const s = (by[it.d] ??= { ok: 0, said: 0, wrong: 0, invented: 0, lines: [] });
  for (const f of fields) {
    const e = it.expected[f.key] ?? null, g = got[f.key] ?? null;
    if (e !== null) { s.said++; if (g === e) s.ok++; else { if (g !== null) s.wrong++; s.lines.push(`${it.id} ${f.key}: want ${e}, got ${g} | ${it.transcript}`); } }
    else if (g !== null) { s.invented++; s.lines.push(`${it.id} ${f.key}: not said, got ${g} | ${it.transcript}`); }
  }
}
for (const [d, s] of Object.entries(by)) {
  console.log(`${d.padEnd(9)} correct ${s.ok}/${s.said} (${Math.round((100 * s.ok) / s.said)}%), wrong ${s.wrong}, invented ${s.invented}`);
  if (process.argv.includes("--show")) for (const l of s.lines) console.log("   " + l);
}
