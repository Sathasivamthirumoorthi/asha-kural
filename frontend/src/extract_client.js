// Extraction engine switch (AUTO):
//   1. The rule parser runs at once on the phone (works offline). Its numbers are trusted most:
//      small LLMs get Tamil number words wrong (docs/ANALYSIS.md, Phase 0 test).
//   2. When online, /api/extract (Ollama) runs too; its answers only fill the gaps the rules left.
//   3. Offline, pregnancy (ANC) form, offline AI switched on: FunctionGemma on the phone fills the
//      gaps (fg_extract.js). Online nothing changes: the server fills them as before.
// Per-field recording uses the rule parser only.
import { FG_TEMPLATE, fgEnabled, fgFillSection, isEnglish } from "./fg_extract.js";
import { parseField, parseSection } from "./rules_parser.js";


/**
 * Merge rule-parser and LLM results for one section.
 * Rules first for numbers and yes/no; the LLM only fills gaps. Text: LLM first.
 * Every value that came from the LLM is marked needs_review (the worker confirms it).
 */
export function mergeResults(rules, llm, fields) {
  const out = { values: {}, snippets: {}, needs_review: [], engine: llm ? "rules+llm" : "rules", sources: {} };
  for (const f of fields) {
    const k = f.key;
    if (!(k in rules.values) && !(k in (llm?.values ?? {}))) continue;
    const rv = rules.values[k] ?? null;
    const lv = llm?.values?.[k] ?? null;
    let v = null;
    let src = null;
    if (f.type === "text") [v, src] = lv !== null ? [lv, "llm"] : [rv, "rules"];
    else [v, src] = rv !== null ? [rv, "rules"] : [lv, "llm"];
    out.values[k] = v;
    if (v === null) continue;
    out.sources[k] = src;
    out.snippets[k] = (src === "llm" ? llm.snippets?.[k] : rules.snippets?.[k]) ?? null;
    // Every LLM answer is shown as "check this": in the eval the small model invented answers
    // that were never said (docs/ANALYSIS.md). Rule-parser answers are tied to the words heard.
    if (src === "llm") out.needs_review.push(k);
  }
  return out;
}

async function callServer(section, transcript, timeoutMs, templateId) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, transcript, ...(templateId ? { template_id: templateId } : {}) }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`server ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extract one section. Returns the rule result at once, and `final`, a promise of the merged result
 * (equal to the rule result when offline, slow or failing; `final.fallback` says why).
 */
// `english`: optional async () => English text of the same speech (offline Whisper translate), used
// only by the offline AI when her words are not English. Never shown, never given to the rules.
export function extractSection(sectionId, transcript, fields, { timeoutMs = 20000, templateId = null, english = null } = {}) {
  const usable = fields.filter((f) => !f.worker_only && !f.auto);
  const rules = parseSection(transcript, usable);
  const final = (async () => {
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    if (offline && templateId === FG_TEMPLATE && fgEnabled()) {
      const gaps = usable.some((f) => f.type !== "text" && rules.values[f.key] === null);
      if (!gaps) return { ...mergeResults(rules, null, usable), fallback: "offline" };
      try {
        const text = isEnglish(transcript) ? transcript : english ? await english() : null;
        const fg = text ? await fgFillSection(sectionId, text, usable) : null;
        if (fg) return { ...mergeResults(rules, fg, usable), engine: "rules+functiongemma", model: "functiongemma-270m-anc-q8", fg_seconds: fg.seconds, fg_dropped: fg.dropped, fg_text: text };
        return { ...mergeResults(rules, null, usable), fallback: "offline; functiongemma: no English text" };
      } catch (err) {
        return { ...mergeResults(rules, null, usable), fallback: `offline; functiongemma: ${err.message}` };
      }
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) return { ...mergeResults(rules, null, usable), fallback: "offline" };
    try {
      const llm = await callServer(sectionId, transcript, timeoutMs, templateId);
      return { ...mergeResults(rules, llm, usable), model: llm.model };
    } catch (err) {
      return { ...mergeResults(rules, null, usable), fallback: err.name === "AbortError" ? "timeout" : err.message };
    }
  })();
  return { rules: mergeResults(rules, null, usable), final };
}

/** One field (mic on a single question). Rules only: fast, offline. */
export function extractField(transcript, field) {
  return mergeResults(parseField(transcript, field), null, [field]);
}
