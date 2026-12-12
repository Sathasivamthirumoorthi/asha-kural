// Test transcripts that must never be trained on (ANC en/ta/mix, dialect, dialect hold-out),
// and the "near copy" test shared by make_train_data_ta.mjs and check_holdout.mjs.
import { readFileSync } from "node:fs";

const FILES = ["anc_transcripts.json", "dialect_transcripts.json", "dialect_holdout.json"];
export const norm = (s) => s.toLowerCase().normalize("NFC").replace(/[.,!?;:"'()\-]/g, " ").replace(/\s+/g, " ").trim();
export function testTranscripts() {
  return FILES.flatMap((f) => JSON.parse(readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).items.map((x) => ({ id: x.id, text: x.transcript, n: norm(x.transcript) })));
}
const grams = (s) => {
  const t = ` ${norm(s)} `;
  const g = new Set();
  for (let i = 0; i + 3 <= t.length; i++) g.add(t.slice(i, i + 3));
  return g;
};
/** Character-trigram Jaccard similarity of two texts (0..1). */
export function similarity(a, b) {
  const A = grams(a), B = grams(b);
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both || 1);
}
export const NEAR = 0.7;
/** Near copy: the test transcript is inside the training text, or they are >= NEAR similar. */
export const similar = (train, test) => norm(train).includes(norm(test)) || similarity(train, test) >= NEAR;
