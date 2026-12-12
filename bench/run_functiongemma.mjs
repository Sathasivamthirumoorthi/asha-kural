// FunctionGemma bench (phase 1-2): transcript -> function call -> ANC form values.
// Scores FunctionGemma 270M (base, no fine-tuning) against our rules parser on the same items.
//
// Per field: correct, wrong value (incl. yes/no flips), missed (said but empty),
// invented (not said but filled: target 0). Also by language and by tag, and seconds per item.
//
// Usage (the runtime and model live outside OneDrive, see bench/README.md):
//   BENCH_RT=<dir with node_modules/@huggingface/transformers and models/> \
//   node bench/run_functiongemma.mjs [--model asha/functiongemma-anc-ONNX] [--dtype fp32|q4|q4f16|q8] [--prompt plain|instructed] [--limit N] [--only en|ta|mix]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseSection } from "../frontend/src/rules_parser.js";
import { validateValue } from "../frontend/src/validation.js";
import { readOutput } from "../frontend/src/fg_extract.js";
import { DEVELOPER, sectionFields, tools, userText as makeUserText } from "./anc_tools.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : dflt);
const DTYPE = opt("dtype", "fp32");
const PROMPT = opt("prompt", "instructed");
const LIMIT = Number(opt("limit", 1000));
const ONLY = opt("only", null);
const RT = process.env.BENCH_RT;
// --outputs file.json: score raw outputs made elsewhere (e.g. the fine-tuned model in Python): {id: text}
const OUTPUTS = opt("outputs", null);
const LABEL = opt("label", null);
// --items dialect_transcripts.json: another item file under bench/ (lang = its "d" field)
const ITEMS = opt("items", "anc_transcripts.json");
// --guard: keep a value only if a cue word of its field was said (the app's readOutput)
const GUARD = args.includes("--guard");
if (!RT && !OUTPUTS) throw new Error("Set BENCH_RT to the runtime folder (node_modules + models), or pass --outputs");

const root = new URL("../", import.meta.url);
const data = JSON.parse(readFileSync(new URL(`bench/${ITEMS}`, root), "utf8"));
for (const x of data.items) (x.lang ??= x.d), (x.tags ??= []);
const items = data.items.filter((x) => !ONLY || x.lang === ONLY).slice(0, LIMIT);

// ---- FunctionGemma output -> values ----
// <start_function_call>call:name{key:<escape>value<escape>,key2:12}<end_function_call>
export function parseCalls(text) {
  const values = {};
  const raw = [];
  for (const m of text.matchAll(/call:([\w.]+)\{([\s\S]*?)\}(?=<end_function_call>|$)/g)) {
    const body = m[2];
    for (const p of body.matchAll(/(\w+):(?:<escape>([\s\S]*?)<escape>|([^,}]*))/g)) {
      const v = (p[2] ?? p[3] ?? "").trim();
      raw.push([p[1], v]);
      values[p[1]] = v;
    }
  }
  return { values, raw };
}
function normalise(f, v) {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v).trim().toLowerCase();
  if (f.type === "yes_no") return { true: "yes", false: "no" }[s] ?? s;
  if (f.type === "choice") return s;
  const n = Number(s.replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) && /\d/.test(s) ? n : s;
}

// ---- scoring ----
function score(fields, expected, got) {
  const r = { correct: 0, wrong: 0, flip: 0, missed: 0, invented: 0, said: 0, notSaid: 0, details: [] };
  for (const f of fields) {
    const e = expected[f.key] ?? null;
    const g = got[f.key] ?? null;
    if (e !== null) r.said++;
    else r.notSaid++;
    if (e !== null && g === e) r.correct++;
    else if (e !== null && g === null) r.missed++, r.details.push(`missed ${f.key}=${e}`);
    else if (e !== null) {
      r.wrong++;
      if ((e === "yes" && g === "no") || (e === "no" && g === "yes")) r.flip++;
      r.details.push(`wrong ${f.key}: ${e} -> ${g}`);
    } else if (g !== null) r.invented++, r.details.push(`invented ${f.key}=${g}`);
  }
  return r;
}
const add = (a, b) => { for (const k of ["correct", "wrong", "flip", "missed", "invented", "said", "notSaid"]) a[k] = (a[k] ?? 0) + b[k]; return a; };

// ---- model ----
let runModel;
let loadS = 0;
if (OUTPUTS) {
  const given = JSON.parse(readFileSync(OUTPUTS, "utf8"));
  runModel = async (_section, _transcript, id) => given[id] ?? "";
  console.log(`Scoring outputs from ${OUTPUTS} · ${items.length} items`);
} else {
  const req = createRequire(`${RT}/package.json`);
  const tf = await import(pathToFileURL(req.resolve("@huggingface/transformers")).href);
  tf.env.localModelPath = `${RT}/models/`;
  tf.env.allowRemoteModels = false;
  const MODEL_ID = opt("model", "onnx-community/functiongemma-270m-it-ONNX");
  const t0 = Date.now();
  const tok = await tf.AutoTokenizer.from_pretrained(MODEL_ID);
  const model = await tf.AutoModelForCausalLM.from_pretrained(MODEL_ID, { dtype: DTYPE, device: "cpu" });
  loadS = (Date.now() - t0) / 1000;
  console.log(`FunctionGemma 270M ${DTYPE} loaded in ${loadS.toFixed(1)} s · prompt ${PROMPT} · ${items.length} items`);
  runModel = async (section, transcript) => {
    const msgs = [
      { role: "developer", content: DEVELOPER },
      { role: "user", content: makeUserText(transcript, PROMPT) },
    ];
    const text = tok.apply_chat_template(msgs, { tools: tools[section], tokenize: false, add_generation_prompt: true });
    const inputs = tok(text, { add_special_tokens: false }); // the chat template already starts with <bos>
    const out = await model.generate({ ...inputs, max_new_tokens: 160, do_sample: false });
    return tok.decode(out.slice(null, [inputs.input_ids.dims[1], null])[0], { skip_special_tokens: false });
  };
}

const totals = { fg: {}, rules: {} };
const byLang = {};
const byTag = {};
let invalid = 0;
const times = [];
const rows = [];
for (const it of items) {
  const fields = sectionFields(it.section);
  const t1 = Date.now();
  const output = await runModel(it.section, it.transcript, it.id);
  const secs = (Date.now() - t1) / 1000;
  times.push(secs);
  const { values } = parseCalls(output);
  const fg = {};
  if (GUARD) Object.assign(fg, readOutput(output, fields, it.transcript).values);
  else for (const f of fields) {
    const v = normalise(f, values[f.key]);
    if (v === null) continue;
    if (validateValue(f, v)) { invalid++; continue; } // dropped, like the app would
    fg[f.key] = v;
  }
  const rp = parseSection(it.transcript, fields).values;
  const rules = Object.fromEntries(Object.entries(rp).filter(([, v]) => v !== null && v !== undefined));
  const sf = score(fields, it.expected, fg);
  const sr = score(fields, it.expected, rules);
  add(totals.fg, sf);
  add(totals.rules, sr);
  for (const [bucket, keys] of [[byLang, [it.lang]], [byTag, it.tags.filter((t) => !["en", "ta", "mix"].includes(t))]]) {
    for (const k of keys) {
      bucket[k] ??= { fg: {}, rules: {}, n: 0 };
      bucket[k].n++;
      add(bucket[k].fg, sf);
      add(bucket[k].rules, sr);
    }
  }
  rows.push({ id: it.id, lang: it.lang, transcript: it.transcript, expected: it.expected, output, fg, rules, fgIssues: sf.details, rulesIssues: sr.details, secs });
  process.stdout.write(`${it.id} ${it.lang} ${secs.toFixed(1)}s fg ${sf.correct}/${sf.said}${sf.invented ? ` +${sf.invented} invented` : ""} · rules ${sr.correct}/${sr.said}${sr.invented ? ` +${sr.invented} invented` : ""}\n`);
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : "-");
const line = (name, t) =>
  `| ${name} | ${t.correct}/${t.said} (${pct(t.correct, t.said)}) | ${t.wrong} (${t.flip} flips) | ${t.missed} | ${t.invented} of ${t.notSaid} (${pct(t.invented, t.notSaid)}) |`;
const sorted = [...times].sort((a, b) => a - b);
const source = OUTPUTS ? `outputs from ${OUTPUTS.split(/[\\/]/).pop()}` : `model ${DTYPE} on this laptop's CPU, loaded in ${loadS.toFixed(1)} s`;
let md = `# FunctionGemma 270M (${LABEL ?? "base"}) vs rules parser, ANC\n\n${items.length} synthetic items (${ITEMS}) · ${source} · prompt "${PROMPT}"${GUARD ? " · cue-word guard on" : ""}\n\n`;
md += `| Engine | Correct (of said) | Wrong value | Missed | Invented (of not said) |\n|---|---|---|---|---|\n${line("FunctionGemma", totals.fg)}\n${line("Rules parser", totals.rules)}\n\n`;
md += `FunctionGemma seconds per item: median ${sorted[Math.floor(sorted.length / 2)].toFixed(1)}, slowest ${sorted.at(-1).toFixed(1)}. Values dropped as invalid: ${invalid}.\n\n`;
md += `## By language\n\n| Language | Items | FunctionGemma correct | FG invented | Rules correct | Rules invented |\n|---|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(byLang)) md += `| ${k} | ${v.n} | ${pct(v.fg.correct, v.fg.said)} | ${v.fg.invented} | ${pct(v.rules.correct, v.rules.said)} | ${v.rules.invented} |\n`;
md += `\n## By kind of answer\n\n| Tag | Items | FunctionGemma correct | FG flips | Rules correct | Rules flips |\n|---|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(byTag)) md += `| ${k} | ${v.n} | ${pct(v.fg.correct, v.fg.said)} | ${v.fg.flip} | ${pct(v.rules.correct, v.rules.said)} | ${v.rules.flip} |\n`;

mkdirSync(new URL("bench/results/", root), { recursive: true });
const tag = LABEL ?? `base_${DTYPE}_${PROMPT}${ONLY ? `_${ONLY}` : ""}`;
writeFileSync(new URL(`bench/results/${tag}.md`, root), md);
writeFileSync(new URL(`bench/results/${tag}.json`, root), JSON.stringify({ dtype: DTYPE, prompt: PROMPT, totals, byLang, byTag, rows }, null, 1));
console.log("\n" + md);
