// Voice for the new-birth card (Annexure 1a). Pure functions, no DOM; tested in frontend/tests/card_voice.test.mjs.
//
// Same engine switch as a visit section (extract_client.js): the rule parser runs at once on the phone
// (offline) and is trusted for choices, dates and numbers; when online the server LLM (section "card")
// fills only the gaps, and text (names) prefers the LLM. Every LLM answer is marked "check this".
// Field list, cue words and option words: template `card_voice` (shared with the server).
import { mergeResults } from "./extract_client.js";
import { cloudFailed, cloudRecovered, useCloud } from "./net_mode.js";
import { norm, tokenize } from "./rules_parser.js";
import { addDays } from "./schedule.js";

const NEGATIVE = ["இல்லை", "இல்ல", "இல்லே", "பண்ணல", "செய்யல", "செய்யவில்லை", "ஆகல", "வாங்கல", "not", "no", "yet", "pending", "இன்னும்"];
const POSITIVE = ["பண்ணிட்டோம்", "பண்ணியாச்சு", "பண்ணிட்டாங்க", "செஞ்சாச்சு", "செய்தாச்சு", "ஆச்சு", "ஆயிடுச்சு", "முடிஞ்சது", "முடிந்தது", "வாங்கியாச்சு", "கிடைச்சுது", "கிடைத்தது", "செய்யப்பட்டது", "done", "yes", "completed", "ஆம்", "ஆமா"];
const DONT_KNOW = ["தெரியாது", "தெரியல", "தெரியலை", "know"];
const FILLERS = new Set(["is", "was", "name", "names", "என்", "என்று", "னு", "ன்னு", "பேரு", "பெயர்", ":", "-", "the", "of"]);
const STOP = new Set(["and", "then", "um", "அப்புறம்", "பிறகு", "அப்பறம்", "ம்"]);

const MONTHS_EN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTHS_TA = ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்", "நவம்பர்", "டிசம்பர்"];
const TODAY_W = ["இன்னைக்கு", "இன்னிக்கு", "இன்று", "இன்றைக்கு", "today"];
const YESTERDAY_W = ["நேற்று", "நேத்து", "நேத்திக்கு", "நேற்றைக்கு", "yesterday"];
const DAY_BEFORE_W = ["முந்தாநாள்", "முந்தாநேத்து", "முந்தா", "முந்தைய"];

const words = (cue) => norm(cue).split(/\s+/).filter(Boolean);
/** One spoken word against one cue word: short cue words must match exactly ("ஆண்" is not "ஆண்டு"), longer ones as a prefix (Tamil suffixes). */
const wordMatches = (w, c) => (c.length <= 3 ? w === c : w.startsWith(c));
const isWord = (t) => t?.type === "word";

/** Length in tokens of `cue` matched at token i, else 0. */
function matchAt(tokens, i, cue) {
  const cw = words(cue);
  for (let j = 0; j < cw.length; j++) if (!isWord(tokens[i + j]) || !wordMatches(tokens[i + j].w, cw[j])) return 0;
  return cw.length;
}

/** Every place a cue is said: [{i, n}] in order. */
function findAll(tokens, cues) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = Math.max(0, ...cues.map((c) => matchAt(tokens, i, c)));
    if (n) out.push({ i, n });
  }
  return out;
}

const span = (text, tokens, from, to) => text.slice(tokens[from].start, tokens[Math.min(to, tokens.length - 1)].end).trim();
const inList = (w, list) => list.some((x) => wordMatches(w, norm(x)));

// ---------------------------------------------------------------- per field

function parseChoice(text, tokens, field) {
  // The option said last wins: the worker may correct herself.
  let best = null;
  for (const o of field.options) {
    for (const m of findAll(tokens, o.voice_cues ?? [])) if (!best || m.i >= best.m.i) best = { o, m };
  }
  return best ? { value: best.o.value, snippet: span(text, tokens, best.m.i, best.m.i + best.m.n - 1) } : null;
}

function parseStillBirth(text, tokens, field) {
  const yes = findAll(tokens, field.voice_yes ?? []).map((m) => ({ m, v: "yes" }));
  const no = findAll(tokens, field.voice_no ?? []).map((m) => ({ m, v: "no" }));
  const last = [...yes, ...no].sort((a, b) => a.m.i - b.m.i).at(-1);
  return last ? { value: last.v, snippet: span(text, tokens, last.m.i, last.m.i + last.m.n - 1) } : null;
}

/** Registered or not: look at the words right around the cue. Nothing clear = not filled. */
function parsePolarity(text, tokens, field) {
  const ms = findAll(tokens, field.voice_cues ?? []);
  if (!ms.length) return null;
  const m = ms.at(-1);
  let end = m.i + m.n;
  while (end < tokens.length && end < m.i + m.n + 4 && tokens[end].type !== "punct") end++;
  let start = m.i;
  while (start > 0 && start > m.i - 2 && tokens[start - 1].type !== "punct") start--; // stay in this clause
  const around = tokens.slice(start, end).filter(isWord).map((t) => t.w);
  const snippet = span(text, tokens, start, end - 1);
  if (around.some((w) => inList(w, DONT_KNOW))) return { value: "unknown", snippet };
  if (around.some((w) => inList(w, NEGATIVE))) return { value: "no", snippet };
  const cueWord = tokens[m.i].w;
  if (around.some((w) => inList(w, POSITIVE)) || cueWord.startsWith("registered")) return { value: "yes", snippet };
  return null;
}

/** Name or village said after its cue ("அம்மா பெயர் கலா", "mother's name is Kala Devi"): up to two words. */
function parseText(text, tokens, field, allCues) {
  const ms = findAll(tokens, field.voice_cues ?? []);
  for (const m of ms.reverse()) {
    let i = m.i + m.n;
    while (isWord(tokens[i]) && FILLERS.has(tokens[i].w)) i++;
    const got = [];
    while (got.length < 2 && isWord(tokens[i]) && !STOP.has(tokens[i].w) && !FILLERS.has(tokens[i].w) && !allCues.some((c) => matchAt(tokens, i, c))) {
      got.push(i);
      i++;
    }
    if (!got.length) continue;
    // "கலான்னு" = "Kala," (quoting suffix), not part of the name.
    const value = span(text, tokens, got[0], got.at(-1)).replace(/ன்னு$/, "");
    return { value, snippet: span(text, tokens, m.i, got.at(-1)) };
  }
  return null;
}

function parseWeight(text, tokens, field) {
  const unitAt = (i) => {
    const w = isWord(tokens[i]) ? tokens[i].w : "";
    if (["கிலோ", "kilo", "kg", "kgs"].some((u) => w.startsWith(u))) return 1000;
    if (["கிராம்", "gram", "gm", "gms"].some((u) => w.startsWith(u)) || w === "g") return 1;
    return null;
  };
  const toGrams = (i) => {
    const v = tokens[i].v;
    const unit = unitAt(i + 1) ?? (v < 10 ? 1000 : 1);
    const g = Math.round(v * unit);
    return g >= (field.min ?? 300) && g <= (field.max ?? 7000) ? g : null;
  };
  // 1. A number just after "எடை / weight".
  for (const m of findAll(tokens, field.voice_cues ?? []).reverse()) {
    for (let i = m.i + m.n; i < Math.min(tokens.length, m.i + m.n + 4); i++) {
      if (tokens[i].type !== "number") continue;
      const g = toGrams(i);
      if (g) return { value: g, snippet: span(text, tokens, m.i, unitAt(i + 1) ? i + 1 : i) };
    }
  }
  // 2. Any number with a weight unit after it ("இரண்டரை கிலோ").
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].type === "number" && unitAt(i + 1)) {
      const g = toGrams(i);
      if (g) return { value: g, snippet: span(text, tokens, i, i + 1) };
    }
  }
  return null;
}

function monthAt(t) {
  if (!isWord(t)) return null;
  const en = MONTHS_EN.findIndex((m) => t.w.length >= 3 && t.w.startsWith(m));
  if (en >= 0) return en;
  const ta = MONTHS_TA.findIndex((m) => wordMatches(t.w, norm(m)));
  return ta >= 0 ? ta : null;
}

/** A date from "today / yesterday / 2 days ago / 27th (November)". Returns {iso, from, to} or null. */
function dateAt(tokens, i, today) {
  const t = tokens[i];
  const [ty, tm] = today.split("-").map(Number);
  if (isWord(t)) {
    if (inList(t.w, DAY_BEFORE_W)) return { iso: addDays(today, -2), from: i, to: i };
    if (t.w === "day" && tokens[i + 1]?.w === "before" && tokens[i + 2]?.w === "yesterday") return { iso: addDays(today, -2), from: i, to: i + 2 };
    if (inList(t.w, TODAY_W)) return { iso: today, from: i, to: i };
    if (inList(t.w, YESTERDAY_W)) return { iso: addDays(today, -1), from: i, to: i };
    // "November 27"
    const mo = monthAt(t);
    if (mo !== null && tokens[i + 1]?.type === "number") return dayOfMonth(tokens[i + 1].v, mo, ty, tm, today, i, i + 1);
    return null;
  }
  if (t.type !== "number") return null;
  const n1 = tokens[i + 1];
  const n2 = tokens[i + 2];
  // "ரெண்டு நாள் முன்னாடி", "2 days ago"
  if (isWord(n1) && ["நாள்", "நாளை", "நாட்", "day"].some((d) => n1.w.startsWith(d)) && isWord(n2) && ["முன்", "முந்தி", "ago", "before", "back"].some((d) => n2.w.startsWith(d))) {
    return Number.isInteger(t.v) && t.v >= 0 && t.v <= 60 ? { iso: addDays(today, -t.v), from: i, to: i + 2 } : null;
  }
  // "27ஆம் தேதி", "27th November", "27 நவம்பர்"
  let j = i + 1;
  let ordinal = false;
  if (isWord(tokens[j]) && ["ஆம்", "ம்", "th", "st", "nd", "rd"].includes(tokens[j].w)) {
    ordinal = true;
    j++;
  }
  const mo = monthAt(tokens[j]);
  if (mo !== null) return dayOfMonth(t.v, mo, ty, tm, today, i, j);
  if (isWord(tokens[j]) && ["தேதி", "date"].some((d) => tokens[j].w.startsWith(d))) return dayOfMonth(t.v, tm - 1, ty, tm, today, i, j, true);
  if (ordinal) return dayOfMonth(t.v, tm - 1, ty, tm, today, i, j - 1, true);
  return null;
}

function dayOfMonth(d, month0, ty, tm, today, from, to, thisOrLastMonth = false) {
  if (!Number.isInteger(d) || d < 1 || d > 31) return null;
  let y = ty;
  let m = month0;
  const iso = () => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (iso() > today) {
    if (thisOrLastMonth) {
      m -= 1;
      if (m < 0) [m, y] = [11, y - 1];
    } else y -= 1;
  }
  const s = iso();
  return Number.isNaN(Date.parse(s)) || new Date(s).getUTCDate() !== d ? null : { iso: s, from, to };
}

/**
 * Delivery date: the last date said that belongs to the delivery. A date belongs to the nearest
 * delivery or discharge word in its own clause ("நேத்து டிஸ்சார்ஜ்" = discharged yesterday); with neither, to the delivery.
 */
function parseDeliveryDate(text, tokens, today, deliveryCues, dischargeCues) {
  const deliveryAt = findAll(tokens, deliveryCues).map((m) => m.i);
  const dischargeAt = findAll(tokens, dischargeCues).map((m) => m.i);
  const clauseOf = (i) => {
    let a = i;
    let b = i;
    while (a > 0 && tokens[a - 1].type !== "punct") a--;
    while (b < tokens.length - 1 && tokens[b + 1].type !== "punct") b++;
    return [a, b];
  };
  const nearest = (list, d, [a, b]) => Math.min(Infinity, ...list.filter((i) => i >= a && i <= b).map((i) => (i < d.from ? d.from - i : Math.max(0, i - d.to))));
  let found = null;
  for (let i = 0; i < tokens.length; i++) {
    const d = dateAt(tokens, i, today);
    if (!d) continue;
    i = d.to;
    const clause = clauseOf(d.from);
    if (nearest(dischargeAt, d, clause) < nearest(deliveryAt, d, clause)) continue;
    found = d;
  }
  return found && found.iso <= today ? { value: found.iso, snippet: span(text, tokens, found.from, found.to) } : null;
}

/** "தாய்ப்பால் அரை மணி நேரத்துல", "breastfed within one hour", "3 மணி நேரம் கழித்து". */
function parseBreastfeeding(text, tokens, field) {
  const ms = findAll(tokens, field.voice_cues ?? []);
  if (!ms.length) return null;
  const m = ms.at(-1);
  const lo = Math.max(0, m.i - 6);
  const hi = Math.min(tokens.length, m.i + m.n + 8);
  const win = tokens.slice(lo, hi);
  const snip = (a, b) => span(text, tokens, lo + a, lo + b);
  const isHour = (t) => isWord(t) && ["மணி", "hour", "hr"].some((x) => t.w.startsWith(x));
  for (let k = 0; k < win.length; k++) {
    const t = win[k];
    if (isWord(t) && ["உடனே", "உடனடியா", "உடனடியாக", "immediately"].some((x) => t.w.startsWith(x))) return { value: "lt_1h", snippet: snip(k, k) };
    if (isWord(t) && (t.w === "அரை" || t.w === "half") && win.slice(k + 1, k + 4).some(isHour)) return { value: "lt_1h", snippet: snip(k, k + 2) };
    if (isWord(t) && ["மறுநாள்", "அடுத்த நாள்"].some((x) => t.w.startsWith(x))) return { value: "gt_24h", snippet: snip(k, k) };
    const one = isWord(t) && ["ஒரு", "one", "an", "a"].includes(t.w);
    if ((t.type === "number" || one) && isHour(win[k + 1])) {
      const h = one ? 1 : t.v;
      const after = win.slice(k + 1, k + 4).filter(isWord).map((x) => x.w);
      const before = win.slice(Math.max(0, k - 2), k).filter(isWord).map((x) => x.w);
      const within = after.some((w) => /குள்|உள்ள|ல$|லே$/.test(w)) || before.some((w) => ["within", "under", "less"].includes(w));
      const value = h < 1 || (h === 1 && within) ? "lt_1h" : h <= 4 ? "1_4h" : h <= 24 ? "4_24h" : "gt_24h";
      return { value, snippet: snip(k, Math.min(win.length - 1, k + 2)) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- whole card

/**
 * Rule parser for the card. Values are in the template's terms (yes_no = "yes" / "no" / "unknown",
 * choice = option value, date = YYYY-MM-DD, weight = grams). Unsaid fields are absent, never "no".
 * @returns {{values: object, snippets: object}}
 */
export function parseCard(transcript, fields, today) {
  const tokens = tokenize(transcript);
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  const allCues = fields.flatMap((f) => [...(f.voice_cues ?? []), ...(f.options ?? []).flatMap((o) => o.voice_cues ?? []), ...(f.voice_yes ?? []), ...(f.voice_no ?? [])]);
  const dischargeCues = byKey.discharge_date_mother?.voice_cues ?? [];
  const out = { values: {}, snippets: {} };
  const put = (k, r) => {
    if (!r) return;
    out.values[k] = r.value;
    out.snippets[k] = r.snippet;
  };
  for (const f of fields) {
    if (f.key === "delivery_date") put(f.key, parseDeliveryDate(transcript, tokens, today, f.voice_cues ?? [], dischargeCues));
    else if (f.key === "breastfeeding_started") put(f.key, parseBreastfeeding(transcript, tokens, f));
    else if (f.key === "still_birth") put(f.key, parseStillBirth(transcript, tokens, f));
    else if (f.key === "birth_weight_g") put(f.key, parseWeight(transcript, tokens, f));
    else if (f.type === "choice") put(f.key, parseChoice(transcript, tokens, f));
    else if (f.type === "yes_no") put(f.key, parsePolarity(transcript, tokens, f));
    else if (f.type === "text") put(f.key, parseText(transcript, tokens, f, allCues));
    // Discharge dates: the LLM only (which date is the mother's and which the baby's needs the sentence).
  }
  return out;
}

/** Template terms → card terms: yes/no → true/false; "don't know" and anything invalid → not filled. */
export function toCard(result, today) {
  const values = {};
  for (const [k, v] of Object.entries(result.values)) {
    if (v === null || v === undefined || v === "unknown") continue;
    if (v === "yes" || v === "no") values[k] = v === "yes";
    else if (k.includes("date")) {
      if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today) values[k] = v;
    } else values[k] = v;
  }
  return { values, snippets: result.snippets ?? {}, needs_review: (result.needs_review ?? []).filter((k) => k in values) };
}

async function callServer(transcript, today, timeoutMs, templateId) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section: "card", transcript, today, ...(templateId ? { template_id: templateId } : {}) }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`server ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Like extractSection: `rules` at once (card terms), `final` = rules + LLM gaps (or rules alone when offline / failing).
 */
export function extractCard(transcript, fields, today, { timeoutMs = 20000, templateId = null } = {}) {
  const rules = parseCard(transcript, fields, today);
  const final = (async () => {
    if (!useCloud()) return { ...toCard(mergeResults(rules, null, fields), today), fallback: "offline" };
    try {
      const llm = await callServer(transcript, today, timeoutMs, templateId);
      cloudRecovered();
      return { ...toCard(mergeResults(rules, llm, fields), today), model: llm.model };
    } catch (err) {
      cloudFailed(err);
      return { ...toCard(mergeResults(rules, null, fields), today), fallback: err.name === "AbortError" ? "timeout" : err.message };
    }
  })();
  return { rules: toCard(mergeResults(rules, null, fields), today), final };
}
