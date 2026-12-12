// Extraction engine switch (net_mode.js: Auto / Online / Offline):
//   1. The rule parser runs at once on the phone (works offline). Its numbers are trusted most:
//      small LLMs get Tamil number words wrong (docs/ANALYSIS.md, Phase 0 test).
//   2. Server first (useCloud): /api/extract (Groq) runs too; its answers only fill the gaps the rules left.
//   3. Phone (switch on Offline, no network, or Auto resting after a server failure), pregnancy (ANC)
//      form, offline AI switched on: FunctionGemma on the phone fills the gaps from her words in English
//      or Tamil (fg_extract.js). Also used when the server call fails and the offline AI is ready.
// Per-field recording uses the rule parser only.
import { FG_TEMPLATE, fgEnabled, fgFillSection } from "./fg_extract.js";
import { parseField, parseSection } from "./rules_parser.js";
import { unloadWhisper } from "./whisper.js";
import { crumb } from "./crumbs.js";
import { cloudFailed, cloudRecovered, useCloud } from "./net_mode.js";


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
export function extractSection(sectionId, transcript, fields, { timeoutMs = 20000, templateId = null } = {}) {
  const usable = fields.filter((f) => !f.worker_only && !f.auto);
  const rules = parseSection(transcript, usable);
  const fgReady = templateId === FG_TEMPLATE && fgEnabled();
  // FunctionGemma on the phone fills the gaps; `why` says why the server was not used.
  const onPhone = async (why) => {
    const gaps = usable.some((f) => f.type !== "text" && rules.values[f.key] === null);
    if (!gaps) return { ...mergeResults(rules, null, usable), fallback: why };
    try {
      unloadWhisper(); // free the voice model first: both together crash a phone tab
      crumb("offline AI: running", `${sectionId} · ${why}`);
      const fg = await fgFillSection(sectionId, transcript, usable);
      crumb("offline AI: done", sectionId);
      if (fg) return { ...mergeResults(rules, fg, usable), engine: "rules+functiongemma", model: "functiongemma-270m-anc-ta", fg_seconds: fg.seconds, fg_dropped: fg.dropped, ...(why === "offline" ? {} : { fallback: why }) };
      return { ...mergeResults(rules, null, usable), fallback: `${why}; functiongemma: section not covered` };
    } catch (err) {
      return { ...mergeResults(rules, null, usable), fallback: `${why}; functiongemma: ${err.message}` };
    }
  };
  const final = (async () => {
    if (!useCloud()) return fgReady ? onPhone("offline") : { ...mergeResults(rules, null, usable), fallback: "offline" };
    try {
      const llm = await callServer(sectionId, transcript, timeoutMs, templateId);
      cloudRecovered();
      return { ...mergeResults(rules, llm, usable), model: llm.model };
    } catch (err) {
      cloudFailed(err); // Auto: the next sections go to the phone for a short while
      const why = err.name === "AbortError" ? "timeout" : err.message;
      return fgReady ? onPhone(why) : { ...mergeResults(rules, null, usable), fallback: why };
    }
  })();
  return { rules: mergeResults(rules, null, usable), final };
}

/** One field (mic on a single question). Rules only: fast, offline. */
export function extractField(transcript, field) {
  return mergeResults(parseField(transcript, field), null, [field]);
}
