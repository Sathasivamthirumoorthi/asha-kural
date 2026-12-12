// Whole-visit voice eval: 200 visits per form, made by joining one test sentence per section in a
// shuffled order, then filled by whole_visit.js parseVisit (one talk, every section).
//   node bench/whole_visit_eval.mjs            sentences joined with ". " (her pauses / each recording)
//   node bench/whole_visit_eval.mjs --run-on   joined with spaces only (one long run-on)
import { readFileSync } from "node:fs";
import { parseSection } from "../frontend/src/rules_parser.js";
import { parseVisit } from "../frontend/src/whole_visit.js";

const runOn = process.argv.includes("--run-on");
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const forms = {
  pregnancy: { tpl: read("../frontend/assets/anc_home_visit.v1.json"), items: read("./anc_transcripts.json").items },
  newborn: { tpl: read("../frontend/assets/hbnc_home_visit.v1.json"), items: ((j) => j.items ?? j)(read("../frontend/dev/transcripts.json")) },
};
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (const [name, { tpl, items }] of Object.entries(forms)) {
  seed = 7;
  const secIds = [...new Set(items.map((i) => i.section))];
  const sections = tpl.sections.map((s) => ({ id: s.id, fields: s.fields.filter((f) => !f.worker_only && !f.auto) })).filter((s) => s.fields.length && s.id !== "header" && s.id !== "sign");
  const t = { section: { ok: 0, wrong: 0, inv: 0 }, whole: { ok: 0, wrong: 0, inv: 0 }, n: 0 };
  for (let v = 0; v < 200; v++) {
    const picks = secIds.map((s) => { const c = items.filter((i) => i.section === s); return c[Math.floor(rnd() * c.length)]; }).sort(() => rnd() - 0.5);
    const talk = runOn ? picks.map((p) => p.transcript).join(" ") : picks.map((p) => p.transcript.replace(/[.,]?\s*$/, "")).join(". ");
    const exp = Object.assign({}, ...picks.map((p) => p.expected));
    const whole = parseVisit(talk, sections).values;
    const bySection = Object.assign({}, ...picks.map((p) => parseSection(p.transcript, sections.find((s) => s.id === p.section).fields).values));
    for (const s of sections) for (const f of s.fields) {
      const e = exp[f.key] ?? null;
      if (e !== null) t.n++;
      for (const [mode, got] of [["section", bySection], ["whole", whole]]) {
        const g = got[f.key] ?? null;
        if (e !== null) { if (g == e) t[mode].ok++; else if (g !== null) t[mode].wrong++; }
        else if (g !== null) t[mode].inv++;
      }
    }
  }
  const f = (x) => `${Math.round((100 * x.ok) / t.n)}% right · ${x.wrong} wrong · ${x.inv} invented`;
  console.log(`${name} (${t.n} answers, ${runOn ? "run-on" : "with pauses"})\n  speak this section : ${f(t.section)}\n  speak whole visit  : ${f(t.whole)}`);
}
