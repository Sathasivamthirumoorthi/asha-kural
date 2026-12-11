// Score the offline voice path on recorded clips (see bench/README.md, "Voice").
//   BENCH_RT=<rt> node bench/voice_eval.mjs <clipsDir> [--fg]
// <clipsDir>/clips.json: [{id, d, section, transcript, expected}]; out_<model>_<task>.json: {id: {text, s}}
// from the Whisper runner. Steps scored, like the app:
//   1. Whisper writes her Tamil -> rules parser.
//   2. (--fg) Whisper translates the same clip -> FunctionGemma fills only what the rules left, guarded.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseSection } from "../frontend/src/rules_parser.js";
import { isEnglish, promptMessages, readOutput } from "../frontend/src/fg_extract.js";
import { sectionFields } from "./anc_tools.mjs";

const dir = process.argv[2];
const SPLIT = process.argv.includes("--split") ? process.argv[process.argv.indexOf("--split") + 1] : null;
const clips = JSON.parse(readFileSync(`${dir}/clips.json`, "utf8")).filter((c) => !SPLIT || c.split === SPLIT);
const load = (m, t) => (existsSync(`${dir}/out_${m}_${t}.json`) ? JSON.parse(readFileSync(`${dir}/out_${m}_${t}.json`, "utf8")) : null);
const tools = JSON.parse(readFileSync(new URL("../frontend/assets/fg_anc_tools.json", import.meta.url), "utf8"));

function score(fields, expected, got, acc) {
  for (const f of fields) {
    const e = expected[f.key] ?? null, g = got[f.key] ?? null;
    if (e !== null) { acc.said++; if (g === e) acc.ok++; else if (g !== null) { acc.wrong++; if ((e === "yes" && g === "no") || (e === "no" && g === "yes")) acc.flip++; } }
    else if (g !== null) acc.invented++;
  }
}
const blank = () => ({ ok: 0, said: 0, wrong: 0, flip: 0, invented: 0 });
const fmt = (a) => `${a.ok}/${a.said} (${Math.round((100 * a.ok) / a.said)}%) · wrong ${a.wrong} (flips ${a.flip}) · invented ${a.invented}`;
const clean = (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined));

// Ceiling: the rules on the exact sentence that was spoken.
const ceil = blank();
for (const c of clips) score(sectionFields(c.section), c.expected, clean(parseSection(c.transcript, sectionFields(c.section)).values), ceil);
console.log(`Rules on the exact sentence (no Whisper): ${fmt(ceil)}`);

for (const m of ["turbo", "small", "base"]) {
  const tr = load(m, "transcribe");
  if (!tr) continue;
  const all = blank(), byD = {};
  for (const c of clips) {
    const f = sectionFields(c.section);
    const got = clean(parseSection(tr[c.id]?.text ?? "", f).values);
    score(f, c.expected, got, all);
    score(f, c.expected, got, (byD[c.d] ??= blank()));
  }
  const secs = Object.values(tr).map((x) => x.s).sort((a, b) => a - b);
  console.log(`\nWhisper ${m} -> rules: ${fmt(all)} · median ${secs[secs.length >> 1]} s per clip (CPU)`);
  for (const [d, a] of Object.entries(byD)) console.log(`   ${d.padEnd(8)} ${fmt(a)}`);
}

if (process.argv.includes("--fg")) {
  const RT = process.env.BENCH_RT;
  const req = createRequire(`${RT}/package.json`);
  const tf = await import(pathToFileURL(req.resolve("@huggingface/transformers")).href);
  tf.env.localModelPath = `${RT}/models/`;
  tf.env.allowRemoteModels = false;
  const ID = "asha/functiongemma-anc-ONNX";
  const tok = await tf.AutoTokenizer.from_pretrained(ID);
  const model = await tf.AutoModelForCausalLM.from_pretrained(ID, { dtype: "q8", device: "cpu" });
  const runFg = async (section, text) => {
    const prompt = tok.apply_chat_template(promptMessages(tools, text), { tools: tools.tools[section], tokenize: false, add_generation_prompt: true });
    const inputs = tok(prompt, { add_special_tokens: false });
    const out = await model.generate({ ...inputs, max_new_tokens: 160, do_sample: false });
    return tok.decode(out.slice(null, [inputs.input_ids.dims[1], null])[0], { skip_special_tokens: false });
  };
  const heard = load("turbo", "transcribe") ?? load("small", "transcribe");
  for (const m of ["small", "base"]) {
    const en = load(m, "translate");
    if (!en || !heard) continue;
    const rulesOnly = blank(), hybrid = blank(), fgAlone = blank();
    console.log(`\nHybrid: rules on Tamil (${load("turbo", "transcribe") ? "turbo" : "small"}) + FunctionGemma on Whisper ${m}'s English`);
    for (const c of clips) {
      const f = sectionFields(c.section);
      const r = clean(parseSection(heard[c.id].text, f).values);
      const english = en[c.id].text;
      const gaps = f.some((x) => x.type !== "text" && r[x.key] === undefined);
      let added = {};
      if (gaps && isEnglish(english)) {
        const { values } = readOutput(await runFg(c.section, english), f, english);
        added = Object.fromEntries(Object.entries(values).filter(([k]) => r[k] === undefined));
        score(f, c.expected, values, fgAlone);
      }
      score(f, c.expected, r, rulesOnly);
      score(f, c.expected, { ...r, ...added }, hybrid);
      const bad = Object.entries(added).filter(([k, v]) => c.expected[k] !== v);
      console.log(`   ${c.id} ${c.d.padEnd(7)} EN: ${english}${Object.keys(added).length ? `  | AI added ${JSON.stringify(added)}${bad.length ? "  <-- WRONG" : ""}` : ""}`);
    }
    console.log(`   rules only : ${fmt(rulesOnly)}\n   rules + AI : ${fmt(hybrid)}\n   (AI alone on the gap sections: ${fmt(fgAlone)})`);
  }
}
