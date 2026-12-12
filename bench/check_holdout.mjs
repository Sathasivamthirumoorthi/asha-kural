// Fails (exit 1) if any test transcript, or a near copy of one, is in a training file.
// Usage: node bench/check_holdout.mjs [bench/train/anc_train_ta.jsonl ...]  (default: all train/*.jsonl)
import { readFileSync, readdirSync } from "node:fs";
import { testTranscripts, norm, similarity, NEAR } from "./holdout.mjs";

const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(new URL("./train/", import.meta.url)).filter((f) => f.endsWith(".jsonl")).map((f) => new URL(`./train/${f}`, import.meta.url));
const tests = testTranscripts();
let bad = 0, rows = 0, closest = { s: 0 };
for (const f of files) {
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    rows++;
    const { text } = JSON.parse(line);
    const n = norm(text);
    for (const t of tests) {
      const s = similarity(text, t.text);
      if (s > closest.s) closest = { s, text, test: t };
      if (n.includes(t.n) || s >= NEAR) {
        bad++;
        if (bad <= 20) console.log(`HELD-OUT ${t.id} (${s.toFixed(2)}): "${t.text}"  <-  "${text}"`);
      }
    }
  }
}
console.log(`${rows} training rows vs ${tests.length} test transcripts: ${bad} near copies (limit: contains a test transcript, or trigram similarity >= ${NEAR}). Closest: ${closest.s.toFixed(2)} ${closest.test?.id} "${closest.test?.text}" ~ "${closest.text}"`);
process.exit(bad ? 1 : 0);
