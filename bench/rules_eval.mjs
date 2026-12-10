// Rules parser on the ANC form: scores the test set (bench/anc_transcripts.json) and, as a
// separate check with different wording, the English training rows (bench/train/anc_train.jsonl).
// Usage: node bench/rules_eval.mjs [--show test|train] [--lang en|ta|mix] [--max 40]
import { readFileSync } from "node:fs";
import { parseSection } from "../frontend/src/rules_parser.js";
import { sectionFields } from "./anc_tools.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const SHOW = opt("show", null);
const LANG = opt("lang", null);
const MAX = Number(opt("max", 40));

const test = JSON.parse(readFileSync(new URL("./anc_transcripts.json", import.meta.url), "utf8")).items;
const train = readFileSync(new URL("./train/anc_train.jsonl", import.meta.url), "utf8").trim().split("\n").map((l, i) => ({ id: `T${i}`, lang: "en", ...JSON.parse(l), transcript: JSON.parse(l).text }));

function score(items, name) {
  const t = { correct: 0, said: 0, wrong: 0, flip: 0, missed: 0, invented: 0, notSaid: 0 };
  const byLang = {};
  const issues = [];
  for (const it of items) {
    if (LANG && it.lang !== LANG) continue;
    const fields = sectionFields(it.section);
    const got = parseSection(it.transcript, fields).values;
    const L = (byLang[it.lang] ??= { correct: 0, said: 0, invented: 0, flip: 0 });
    for (const f of fields) {
      const e = it.expected[f.key] ?? null;
      const g = got[f.key] ?? null;
      if (e !== null) t.said++, L.said++;
      else t.notSaid++;
      if (e !== null && g === e) t.correct++, L.correct++;
      else if (e !== null && g === null) t.missed++, issues.push([it, `missed ${f.key}=${e}`]);
      else if (e !== null) {
        t.wrong++;
        const flip = (e === "yes" && g === "no") || (e === "no" && g === "yes");
        if (flip) t.flip++, L.flip++;
        issues.push([it, `${flip ? "FLIP" : "wrong"} ${f.key}: ${e} -> ${g}`]);
      } else if (g !== null) t.invented++, L.invented++, issues.push([it, `invented ${f.key}=${g}`]);
    }
  }
  const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : "-");
  console.log(`${name}: correct ${t.correct}/${t.said} (${pct(t.correct, t.said)}) · wrong ${t.wrong} (${t.flip} flips) · missed ${t.missed} · invented ${t.invented}/${t.notSaid}`);
  console.log("   " + Object.entries(byLang).map(([k, v]) => `${k} ${pct(v.correct, v.said)} (flips ${v.flip}, invented ${v.invented})`).join(" · "));
  return issues;
}

const ti = score(test, "TEST  (100 items)");
const tr = score(train, "CHECK (training rows, different wording)");
const show = SHOW === "test" ? ti : SHOW === "train" ? tr : [];
const kinds = {};
for (const [, msg] of show) kinds[msg.split(/[ :=]/).slice(0, 2).join(" ")] = (kinds[msg.split(/[ :=]/).slice(0, 2).join(" ")] ?? 0) + 1;
if (SHOW) {
  console.log("\nTop issues:", Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k} ×${n}`).join(", "));
  for (const [it, msg] of show.slice(0, MAX)) console.log(`${it.id} [${it.lang}] ${msg}  |  ${it.transcript.slice(0, 110)}`);
}
