// Evaluate extraction on frontend/dev/transcripts.json.
//
// Prints per engine: field accuracy, wrongly filled missing fields (target 0), seconds per extraction.
// Engines: rules (the browser parser, run here directly), llm (POST /api/extract), hybrid (the browser merge).
//
// Usage:
//   node scripts/eval_extraction.mjs                       # rules only
//   node scripts/eval_extraction.mjs --llm                 # + llm and hybrid, server at http://localhost:8000
//   node scripts/eval_extraction.mjs --llm --base-url http://localhost:8000 --verbose
//   node scripts/eval_extraction.mjs --llm --delay 13000 --verbose   # Groq free tier pacing
import { readFileSync } from "node:fs";
import { mergeResults } from "../frontend/src/extract_client.js";
import { parseSection } from "../frontend/src/rules_parser.js";

const args = process.argv.slice(2);
const useLlm = args.includes("--llm");
const verbose = args.includes("--verbose");
const baseUrl = args.includes("--base-url") ? args[args.indexOf("--base-url") + 1] : "http://localhost:8000";
// Pause between LLM calls (ms). Groq free tier: 8K tokens/min, ~1.4K tokens per call -> use --delay 13000.
const delayMs = args.includes("--delay") ? Number(args[args.indexOf("--delay") + 1]) : 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = new URL("../", import.meta.url);
const template = JSON.parse(readFileSync(new URL("frontend/assets/hbnc_home_visit.v1.json", root), "utf8"));
const { items } = JSON.parse(readFileSync(new URL("frontend/dev/transcripts.json", root), "utf8"));
const sectionFields = (id) => template.sections.find((s) => s.id === id).fields;

async function llm(section, transcript, retries = 2) {
  const r = await fetch(`${baseUrl}/api/extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ section, transcript }),
  });
  if (r.status === 429 && retries > 0) {
    await sleep(20000); // provider quota window
    return llm(section, transcript, retries - 1);
  }
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

const engines = { rules: { correct: 0, total: 0, wrong: 0, secs: [], model: "rules_parser.js" } };
if (useLlm) {
  engines.llm = { correct: 0, total: 0, wrong: 0, secs: [], errors: 0 };
  engines.hybrid = { correct: 0, total: 0, wrong: 0, secs: [] };
}

function score(name, item, values) {
  const e = engines[name];
  const misses = [];
  for (const [k, want] of Object.entries(item.expected)) {
    e.total++;
    if (values[k] === want) e.correct++;
    else misses.push(`${k}: got ${JSON.stringify(values[k] ?? null)} want ${JSON.stringify(want)}`);
  }
  for (const [k, v] of Object.entries(values)) {
    if (v !== null && v !== undefined && !(k in item.expected)) {
      e.wrong++;
      misses.push(`${k}: wrongly filled ${JSON.stringify(v)}`);
    }
  }
  if (verbose && misses.length) console.log(`  [${name}] ${item.id}: ${misses.join("; ")}`);
}

for (const item of items) {
  const fields = sectionFields(item.section);
  let t0 = performance.now();
  const rules = parseSection(item.transcript, fields);
  engines.rules.secs.push((performance.now() - t0) / 1000);
  score("rules", item, rules.values);

  if (useLlm) {
    if (delayMs) await sleep(delayMs);
    t0 = performance.now();
    try {
      const out = await llm(item.section, item.transcript);
      engines.llm.secs.push((performance.now() - t0) / 1000);
      engines.llm.model = `${out.engine}:${out.model}`;
      score("llm", item, out.values);
      const merged = mergeResults(rules, out, fields);
      engines.hybrid.secs.push((performance.now() - t0) / 1000);
      score("hybrid", item, merged.values);
    } catch (err) {
      engines.llm.errors++;
      console.log(`  [llm] ${item.id}: ${err.message}`);
    }
  }
}

console.log(`\n${items.length} sentences\n`);
console.log("engine   field accuracy      wrongly filled   s/extraction   model");
for (const [name, e] of Object.entries(engines)) {
  const avg = e.secs.length ? e.secs.reduce((a, b) => a + b, 0) / e.secs.length : NaN;
  const pct = e.total ? ((100 * e.correct) / e.total).toFixed(0) : "-";
  console.log(
    `${name.padEnd(8)} ${`${e.correct}/${e.total} (${pct}%)`.padEnd(19)} ${String(e.wrong).padEnd(16)} ${avg.toFixed(avg < 0.01 ? 4 : 1).padEnd(14)} ${e.model ?? ""}${e.errors ? `  errors: ${e.errors}` : ""}`,
  );
}
