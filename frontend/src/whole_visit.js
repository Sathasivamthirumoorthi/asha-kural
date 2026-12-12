// Whole-visit voice: one talk, every section of the form.
//
// The ASHA speaks while she examines ("BP 140 by 90, weight 58. Iron daily. Headache, feet swelling.
// Delivery at GH."). Each section's rule parser reads the whole talk, so a sentence keeps its context
// (corrections, "not yet"). Then a guard: a value is kept only if, in the sentence it came from, its
// section heard more answers than every other section. A sentence two sections claim equally
// ("அம்மாவுக்கு காய்ச்சல் 98.6" fits the mother's and the baby's temperature) fills nothing: she taps it.
//
// Measured on 200 shuffled whole visits from the test sentences (bench/README.md, "Whole-visit voice"):
//   pregnancy form 98% right, 2 wrong of 2240; newborn form 88% right, 12 wrong, 0 invented of 1800
//   (without the guard: 390 newborn answers were invented from the mother's sentences).
// Sentence breaks matter: each recording and each . ? ! is one; one long run-on fills less (never more).
import { parseSection } from "./rules_parser.js";

const SUBJECT = /(^|\s)(?:அம்மா|தாய்|குழந்தை|பாப்பா|பேபி|mother|baby|mom)/iu;
const filled = (r) => Object.values(r.values).filter((v) => v !== null && v !== undefined).length;

/** Sentences with their place in the text. */
export function sentences(text) {
  const out = [];
  const re = /(?:[^.!?।\n,]|(?<=\d)[.,](?=\d))+/g; // 37.5 and 1,700 stay one number
  let m;
  while ((m = re.exec(text))) {
    // A new subject starts a new sentence too: Whisper on the phone writes no full stops, and
    // "அம்மா…" / "குழந்தை…" is where she moves between the mother's and the baby's questions.
    let start = m.index;
    const sub = new RegExp(SUBJECT.source, "gu");
    let x;
    while ((x = sub.exec(m[0]))) {
      const at = m.index + x.index + x[1].length;
      if (at > start && text.slice(start, at).trim()) { out.push({ start, end: at, text: text.slice(start, at) }); start = at; }
    }
    if (text.slice(start, m.index + m[0].length).trim()) out.push({ start, end: m.index + m[0].length, text: text.slice(start, m.index + m[0].length) });
  }
  return out;
}

/**
 * @param {string} transcript
 * @param {{id: string, fields: object[]}[]} sections fields she may fill (no worker-only, no auto)
 * @returns {{ values, snippets, needs_review: [], engine: "rules", bySection: Record<string,string[]>, textFor: Record<string,string> }}
 *   textFor: the sentences that belong to each section (what the AI reads for that section's gaps).
 */
export function parseVisit(transcript, sections) {
  const segs = sentences(transcript);
  const score = segs.map((g) => sections.map((s) => filled(parseSection(g.text, s.fields))));
  const out = { values: {}, snippets: {}, needs_review: [], engine: "rules", bySection: {}, textFor: {} };
  // Which sentences each section owns: it heard the most answers there, and no other section as many.
  const owner = score.map((sc) => {
    const best = Math.max(0, ...sc);
    const top = sc.flatMap((n, i) => (n === best ? [i] : []));
    return best > 0 && top.length === 1 ? top[0] : -1;
  });
  sections.forEach((s, si) => {
    const r = parseSection(transcript, s.fields);
    const keys = [];
    for (const [k, v] of Object.entries(r.values)) {
      if (v === null || v === undefined) continue;
      const sn = r.snippets[k];
      // Every place these words were said must belong to this section; else another section fits
      // that sentence as well or better ("தொப்புள்ல சீழ் இல்லை" is the cord, not the eyes).
      const places = [];
      for (let at = sn ? transcript.indexOf(sn) : -1; at >= 0; at = transcript.indexOf(sn, at + 1)) places.push(segs.findIndex((g) => at >= g.start && at < g.end));
      if (places.some((gi) => gi >= 0 && owner[gi] !== si)) continue;
      out.values[k] = v;
      if (sn) out.snippets[k] = sn;
      keys.push(k);
    }
    out.bySection[s.id] = keys;
    out.textFor[s.id] = segs.filter((_, gi) => owner[gi] === si).map((g) => g.text.trim()).join(". ");
  });
  return out;
}
