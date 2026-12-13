// Rule-based extraction: Tamil + English numbers, yes / no / don't know, units, field cue words.
// Runs in the browser (offline fallback and the main path for numbers) and in Node (eval, tests).
// Pure functions, no DOM.
//
// Contract (same shape as /api/extract):
//   parseSection(transcript, fields) -> { values, snippets, needs_review, engine: "rules" }
//   parseField(transcript, field)    -> same shape, one key
// Only what was said is filled. Everything else stays null.

// ---------------------------------------------------------------- normalising

const ZW = /[​-‍﻿]/g;
export const norm = (s) => s.normalize("NFC").replace(ZW, "").toLowerCase();
const stripVirama = (s) => s.replace(/்$/, "");

// ---------------------------------------------------------------- number lexicon

// Full words. Colloquial spellings included (ரெண்டு, மூணு, நாலு, அஞ்சு, ...).
const WORDS = {
  பூஜ்யம்: 0, பூஜ்ஜியம்: 0, சைபர்: 0, ஜீரோ: 0,
  ஒன்று: 1, ஒண்ணு: 1, ஒன்னு: 1,
  இரண்டு: 2, ரெண்டு: 2, இரெண்டு: 2, ரண்டு: 2,
  மூன்று: 3, மூணு: 3, மூனு: 3,
  நான்கு: 4, நாலு: 4, நாங்கு: 4,
  ஐந்து: 5, அஞ்சு: 5,
  ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, ஒம்பது: 9, பத்து: 10,
  பதினொன்று: 11, பதினொண்ணு: 11, பதினொன்னு: 11, பன்னிரண்டு: 12, பன்னிரெண்டு: 12, பன்னெண்டு: 12,
  பதிமூன்று: 13, பதின்மூன்று: 13, பதிமூணு: 13, பதினான்கு: 14, பதினாலு: 14, பதினைந்து: 15, பதினஞ்சு: 15,
  பதினாறு: 16, பதினேழு: 17, பதினெட்டு: 18, பத்தொன்பது: 19, பத்தொம்பது: 19,
  இருபது: 20, இருவது: 20, முப்பது: 30, நாற்பது: 40, நாப்பது: 40, ஐம்பது: 50, அம்பது: 50,
  அறுபது: 60, எழுபது: 70, எழுவது: 70, எண்பது: 80, எம்பது: 80, தொண்ணூறு: 90, தொன்னூறு: 90,
  நூறு: 100, இருநூறு: 200, முந்நூறு: 300, முன்னூறு: 300, நானூறு: 400, ஐநூறு: 500, அஞ்சூறு: 500,
  அறுநூறு: 600, எழுநூறு: 700, எண்ணூறு: 800, தொள்ளாயிரம்: 900,
  மூவாயிரம்: 3000, ஐயாயிரம்: 5000,
};

// Combining stems (end in a consonant with inherent "a"): + ு / ி = "20 and ...", + vowel sign = merged compound.
const COMB_STEMS = {
  இருபத்த: 20, இருவத்த: 20, முப்பத்த: 30, நாற்பத்த: 40, நாப்பத்த: 40, ஐம்பத்த: 50, அம்பத்த: 50,
  அறுபத்த: 60, எழுபத்த: 70, எழுவத்த: 70, எண்பத்த: 80, எம்பத்த: 80,
  தொண்ணூற்ற: 90, தொன்னூற்ற: 90, தொண்ணூத்த: 90,
  நூற்ற: 100, நூத்த: 100, இருநூற்ற: 200, இருநூத்த: 200, முந்நூற்ற: 300, முன்னூற்ற: 300, முன்னூத்த: 300,
  நானூற்ற: 400, நானூத்த: 400, ஐநூற்ற: 500, அஞ்சூத்த: 500, அறுநூற்ற: 600, அறுநூத்த: 600,
  எழுநூற்ற: 700, எழுநூத்த: 700, எண்ணூற்ற: 800, எண்ணூத்த: 800, தொள்ளாயிரத்த: 900, ஆயிரத்த: 1000,
};

// A unit whose first vowel merges into the stem: அறுபத்த + ைந்து = அறுபத்தைந்து (65).
const MERGED_UNITS = {
  "ொன்று": 1, "ொண்ணு": 1, "ொன்னு": 1, "ிரண்டு": 2, "ைந்து": 5, "ஞ்சு": 5,
  "ாறு": 6, "ேழு": 7, "ெட்டு": 8, "ொன்பது": 9, "ொம்பது": 9,
};

const ENGLISH = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** key -> { v, kind } ; kinds: n, comb, mult, half, quarter, threeq, point, emph, weak */
function buildLexicon() {
  const lex = new Map();
  const add = (k, v, kind = "n") => lex.set(k, { v, kind });
  for (const [w, v] of Object.entries(WORDS)) {
    add(w, v);
    if (w.endsWith("ு")) {
      const stem = w.slice(0, -1);
      add(stem + "ரை", v + 0.5); // இரண்டரை = 2.5
      add(stem + "ே", v, "emph"); // ரெண்டே (as in ரெண்டே கால் = 2.25)
      if (v < 100) {
        add(stem + "ாயிரம்", v * 1000); // ரெண்டாயிரம் = 2000
        add(stem + "ாயிரத்து", v * 1000, "comb");
        add(stem + "ாயிரத்தி", v * 1000, "comb");
      }
    }
  }
  for (const [stem, v] of Object.entries(COMB_STEMS)) {
    add(stem + "ு", v, "comb");
    add(stem + "ி", v, "comb");
    if (v < 100) for (const [suffix, u] of Object.entries(MERGED_UNITS)) add(stem + suffix, v + u);
  }
  add("ஆயிரம்", 1000, "mult");
  add("அரை", 0.5, "half");
  add("கால்", 0.25, "quarter");
  add("முக்கால்", 0.75, "threeq");
  add("புள்ளி", 0, "point");
  add("பாயிண்ட்", 0, "point");
  add("ஒரு", 1, "weak");
  for (const [w, v] of Object.entries(ENGLISH)) add(w, v);
  add("hundred", 100, "mult");
  add("thousand", 1000, "mult");
  add("half", 0.5, "half");
  add("point", 0, "point");
  return lex;
}

const LEX = buildLexicon();
const TL_NUMBERS = { onnu: 1, ondru: 1, rendu: 2, irandu: 2, moonu: 3, naalu: 4, anju: 5, ainthu: 5, aaru: 6, ezhu: 7, ettu: 8, onbathu: 9, ombathu: 9, pathu: 10 };
const LEX_KEYS = [...LEX.keys()].sort((a, b) => b.length - a.length);
const ENGLISH_WORD = /^[a-z0-9'°][a-z0-9'°-]*$/; // digits only when a number is a cue word (108)

// ---------------------------------------------------------------- vocabulary

const UNIT_WORDS = {
  கிலோ: "kg", kg: "kg", kilo: "kg", kilos: "kg", kgs: "kg", kilogram: "kg", kilograms: "kg",
  கிராம்: "g", g: "g", gram: "g", grams: "g", gm: "g", gms: "g",
  டிகிரி: "deg", degree: "deg", degrees: "deg", "°": "deg",
  செல்சியஸ்: "C", celsius: "C", c: "C", "°c": "C",
  பாரன்ஹீட்: "F", fahrenheit: "F", f: "F", "°f": "F",
};
const COUNT_WORDS = new Set(["தடவை", "முறை", "வேளை", "தரம்", "தான்", "times", "time", "per", "a", "day", "minute", "min", "நிமிஷத்துக்கு", "நிமிடத்திற்கு", "நிமிஷம்", "நிமிடம்"]);
const WEAK_ONE_STOP = ["நாள", "நிமிட", "நிமிஷ", "மணி", "வார", "மாச", "மாத"];
const CORRECTION = new Set(["சாரி", "sorry", "மன்னிக்கணும்", "மன்னிக்கவும்", "திருத்தம்", "actually", "correction", "mean"]);

const UNKNOWN_PREFIX = ["தெரியாது", "தெரியல", "தெரியவில்லை", "தெர்ல", "unknown"];
const NEG_PREFIX = ["இல்லை", "இல்ல", "இல்லே", "கிடையாது", "illa", "illai"];
const NEG_SUFFIX = ["வில்லை", "க்கல", "கல", "டல", "ரல", "ணல", "யல", "ல்லை", "தில்ல", "ில்ல"]; // போகல, கசியல, சாப்புடறதில்ல, மூவ்வில்ல (glued "இல்ல")
// Respect / call endings after the word (Kongu "போகலீங்க", "இருக்குதுங்க"; Madurai "இல்லப்பா"):
// judged again without them when the whole word says nothing.
// "வந்துச்சுங்க" -> "வந்துச்சு"; "போகலீங்க" -> "போகலீ" -> "போகல".
const ENDINGS = ["ங்க", "ப்பா", "ம்மா", "ப்பு"];
function withoutEnding(w) {
  const e = ENDINGS.find((x) => w.endsWith(x) && w.length > x.length + 1);
  if (!e) return [];
  const b = w.slice(0, -e.length);
  if (/[ீி]$/.test(b)) return [b, b.slice(0, -1)];
  // Kongu adds "உ" after a final consonant: "தெரியுமுங்க" = "தெரியும்" + ங்க.
  if (b.endsWith("ு")) return [b, `${b.slice(0, -1)}்`];
  return [b];
}

// Tamil written in English letters (Tanglish: "kaichal illa", "calcium saapdala", "theriyala").
const TL_UNKNOWN = ["theriyala", "theriyalai", "therila", "theriyathu", "theriyadhu", "theriyaadhu", "teriyala", "teriyathu", "theriyalinga"];
const TL_NEG = ["illa", "illai", "ille", "illinga", "illeenga", "illainga", "kidayathu", "kidaiyathu", "kedayathu"];
const TL_NOT_NEG = new Set(["mangala", "mangalaa", "kangala", "kaalgala", "kaigala"]);
const TL_YES = ["irukk", "aama", "aamaa", "aamanga", "theriyum", "undu"];
/** Tamil typed in English letters ("kaichal illa", "theriyala")? Then it is not English for the offline AI. */
export function looksTanglish(text) {
  const words = norm(String(text)).split(/[^a-z']+/).filter(Boolean);
  return words.some((w) => !EN_NEG.has(w) && !EN_YES.has(w) && tanglishPolarity(w) !== null);
}

function tanglishPolarity(w) {
  if (TL_UNKNOWN.some((p) => w.startsWith(p))) return "unknown";
  if (TL_NEG.some((p) => w === p || w.startsWith(p)) || /.(illa|illai)$/.test(w)) return "no";
  // Negative verbs: saapdala, aagala, varala, pannala (not "thalai" head, "mangala" blurred).
  if (w.length >= 6 && /[^aeiou](ala|alinga|aleenga)$/.test(w) && !TL_NOT_NEG.has(w)) return "no";
  if (TL_YES.some((p) => w.startsWith(p))) return "yes";
  if (w.length > 4 && /(uthu|udhu|chu|anga|aanga)$/.test(w)) return "yes"; // vaanguthu, vandhuchu, saapdranga
  return null;
}
const YES_PREFIX = ["ஆமா", "ஆம்", "இருக்கு", "இருக்கிறது", "இருக்குது", "இருக்காங்க", "இருக்கிறார்", "சாப்பிடுறாங்க", "சாப்பிடுகிறார்", "உண்டு", "போட்டாச்சு", "கொடுத்தாச்சு", "குடுத்தாச்சு", "போட்டாங்க", "கொடுத்தாங்க", "குடுத்தாங்க", "நல்லா", "நன்றாக", "சரியா", "சரியாக", "ஒழுங்கா", "வருது", "வருகிறது", "தெரியும்", "yes"];
const YES_SUFFIX = ["க்குது", "குது", "கிறது", "கிறாள்", "கிறான்", "ாங்க", "ச்சு", "ருக்கு", "யுது"];
const PROBLEM_STEMS = ["குறைவ", "குறைச்ச", "கம்மி", "பலவீன", "நிறுத்த", "நின்னு", "மெதுவ", "less", "low", "weak", "stopped", "poor"];

const EN_NEG = new Set(["no", "not", "isn't", "isnt", "doesn't", "doesnt", "never", "without", "nil", "absent", "hasn't", "hasnt", "didn't", "didnt", "none", "cannot", "can't", "cant", "haven't", "havent", "wasn't", "wasnt", "aren't", "arent", "won't", "wont", "pending", "stopped", "left", "missed"]);
const EN_YES = new Set(["yes", "is", "are", "has", "have", "was", "were", "does", "received", "given", "done", "present", "kept", "feeding", "fed", "okay", "ok", "knows"]);
// "doesn't know whether ..." = don't know; "doesn't know the number" = no.
const UNSURE_AFTER = new Set(["if", "whether", "about"]);

function polarityOf(word, nextWord = "", next2 = "") {
  const p = polarityOfWord(word, nextWord, next2);
  if (p !== null || !word) return p;
  for (const base of withoutEnding(word)) {
    const q = polarityOfWord(base, nextWord, next2);
    if (q !== null) return q;
  }
  return null;
}

// Nouns that end like a verb: "மூச்சு" (breath) is not "-ச்சு" (it came).
const NOT_ANSWER = new Set(["மூச்சு", "பேச்சு"]);

function polarityOfWord(word, nextWord = "", next2 = "") {
  if (NOT_ANSWER.has(word)) return null;
  if (word === "don't" || word === "dont") return nextWord === "know" ? "unknown" : null;
  if (word === "not" && (nextWord === "sure" || nextWord === "remember")) return "unknown";
  if (["cannot", "can't", "cant"].includes(word) && (nextWord === "say" || nextWord === "tell")) return "unknown";
  if (["doesn't", "doesnt", "does", "did", "didn't", "didnt"].includes(word) && nextWord === "know" && UNSURE_AFTER.has(next2)) return "unknown";
  if (["does", "do", "did"].includes(word) && nextWord === "not" && (next2 === "remember" || next2 === "know")) return next2 === "remember" ? "unknown" : null;
  if (UNKNOWN_PREFIX.some((p) => word.startsWith(p))) return "unknown";
  if (ENGLISH_WORD.test(word)) {
    if (EN_NEG.has(word)) return "no";
    if (word === "yes") return "yes";
    return tanglishPolarity(word); // other English words are judged in a window around the cue
  }
  if (NEG_PREFIX.some((p) => word.startsWith(p)) || NEG_SUFFIX.some((s) => word.endsWith(s))) return "no";
  // "ஆம்" (yes) must be the whole word: "ஆம்புலன்ஸ்" is ambulance.
  if (YES_PREFIX.some((p) => (p === "ஆம்" ? word === p : word.startsWith(p))) || YES_SUFFIX.some((s) => word.endsWith(s))) {
    // "சரியா தெரியல" (not sure), "நல்லா இல்ல" (not good): the next word decides.
    if (UNKNOWN_PREFIX.some((p) => nextWord.startsWith(p)) || NEG_PREFIX.some((p) => nextWord.startsWith(p))) return null;
    return "yes";
  }
  return null;
}

// ---------------------------------------------------------------- tokenising

/** Words with their character spans in the original text. */
function rawTokens(text) {
  const re = /\d+(?:[.,]\d+)*|[^\s\d,;!?।.]+|[,;!?।.]/g;
  const out = [];
  for (const m of text.matchAll(re)) out.push({ raw: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

function segment(word) {
  const parts = [];
  let i = 0;
  while (i < word.length) {
    const rest = word.slice(i);
    const key = LEX_KEYS.find((k) => rest.startsWith(k));
    if (!key) break;
    parts.push({ ...LEX.get(key), text: key });
    i += key.length;
  }
  return { parts, rest: word.slice(i) };
}

/** Items: {type:"word"|"punct"|"digits"|"morph", ...} with start/end. */
function lexItems(text) {
  const items = [];
  for (const t of rawTokens(text)) {
    if (/^[,;!?।.]$/.test(t.raw)) {
      items.push({ type: "punct", start: t.start, end: t.end });
      continue;
    }
    if (/^\d/.test(t.raw)) {
      const v = Number(t.raw.replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
      items.push({ type: "digits", v, text: t.raw, start: t.start, end: t.end });
      continue;
    }
    const w = norm(t.raw);
    if (TL_NUMBERS[w] !== undefined) {
      // Tanglish number: whole word only ("onnu" is 1, "onnum" is "nothing").
      items.push({ type: "morph", v: TL_NUMBERS[w], kind: "n", text: w, start: t.start, end: t.end });
      continue;
    }
    const { parts, rest } = segment(w);
    // A number word must be the whole word or be followed by a particle; "கால்களும்" (legs) is a word.
    const usable = parts.length && !(parts.length === 1 && ["quarter", "weak", "half", "point"].includes(parts[0].kind) && rest);
    if (usable) {
      for (const p of parts) items.push({ type: "morph", ...p, start: t.start, end: t.end });
      if (rest) items.push({ type: "word", w: rest, start: t.start, end: t.end, particle: true });
    } else {
      items.push({ type: "word", w, start: t.start, end: t.end });
    }
  }
  return items;
}

const place = (v) => (v % 1000 === 0 ? 1000 : v % 100 === 0 ? 100 : v % 10 === 0 && v >= 20 ? 10 : 1);

/** Join number morphs into numbers. Returns items with {type:"number", v, start, end}. */
export function tokenize(text) {
  const items = lexItems(text);
  const out = [];
  let cur = null;

  const flush = () => {
    if (!cur) return;
    let v = cur.v;
    if (cur.frac) v = Number(`${Math.trunc(cur.v)}.${cur.frac}`);
    out.push({ type: "number", v, start: cur.start, end: cur.end });
    cur = null;
  };

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const next = items[i + 1];
    if (it.type === "digits") {
      if (cur?.point) {
        cur.frac = (cur.frac ?? "") + it.text.replace(/\D/g, "");
        cur.end = it.end;
        cur.point = false;
        flush();
      } else {
        flush();
        cur = { v: it.v, start: it.start, end: it.end, last: it.v };
      }
      continue;
    }
    if (it.type !== "morph") {
      // English "and" / "a" inside "two and a half"
      if (it.type === "word" && cur && (it.w === "and" || it.w === "a")) {
        const after = items.slice(i + 1).find((x) => !(x.type === "word" && (x.w === "and" || x.w === "a")));
        if (after?.type === "morph" && after.kind === "half") continue;
        // "one hundred and forty" = 140
        if (it.w === "and" && after?.type === "morph" && after.kind === "n" && cur.last >= 100 && after.v < cur.last) continue;
      }
      flush();
      out.push(it);
      continue;
    }
    const { v, kind } = it;
    if (kind === "weak") {
      // ஒரு = "one" only when it counts something; not in "ஒரு நாளைக்கு" (per day) or before another number.
      const nw = next?.type === "word" ? next.w : "";
      if (next?.type === "morph" || next?.type === "digits" || WEAK_ONE_STOP.some((p) => nw.startsWith(p))) {
        flush();
        out.push({ type: "word", w: "ஒரு", start: it.start, end: it.end });
        continue;
      }
    }
    if (kind === "point") {
      if (cur && !cur.frac && Number.isInteger(cur.v)) {
        cur.point = true;
        cur.end = it.end;
      } else {
        flush();
        out.push({ type: "word", w: it.text, start: it.start, end: it.end });
      }
      continue;
    }
    if (cur?.point) {
      if (Number.isInteger(v) && v < 100 && kind !== "mult") {
        cur.frac = (cur.frac ?? "") + String(v);
        cur.end = it.end;
        continue;
      }
      cur.point = false;
    }
    if (kind === "half") {
      if (cur && Number.isInteger(cur.v) && !cur.frac) {
        cur.v += 0.5;
        cur.end = it.end;
        flush();
      } else {
        flush();
        cur = { v: 0.5, start: it.start, end: it.end, last: 0.5 };
      }
      continue;
    }
    if (kind === "quarter" || kind === "threeq") {
      if (cur?.emph || (kind === "threeq" && cur)) {
        cur.v += v;
        cur.end = it.end;
        flush();
      } else if (kind === "threeq") {
        flush();
        cur = { v, start: it.start, end: it.end, last: v };
      } else {
        flush();
        out.push({ type: "word", w: it.text, start: it.start, end: it.end });
      }
      continue;
    }
    if (kind === "mult") {
      if (cur && cur.v < v) {
        cur.v *= v;
        cur.last = v;
        cur.end = it.end;
      } else {
        flush();
        cur = { v, start: it.start, end: it.end, last: v };
      }
      continue;
    }
    // English spoken shorthand for hundreds: "one forty" = 140, "one twenty five" = 125 (BP is said so).
    // Only English words: Tamil numbers are said in full.
    const en = Object.hasOwn(ENGLISH, it.text ?? "");
    if (en && cur?.en && cur.v === cur.last && Number.isInteger(cur.v) && cur.v >= 1 && cur.v <= 9 && Number.isInteger(v) && v >= 10 && v < 100) {
      cur.v = cur.v * 100 + v;
      cur.last = v;
      cur.end = it.end;
      continue;
    }
    // plain numbers, combining forms, emphatic forms
    if (cur && !cur.emph && Number.isInteger(cur.v) && v < place(cur.last)) {
      cur.v += v;
      cur.last = v;
      cur.end = it.end;
    } else {
      flush();
      cur = { v, start: it.start, end: it.end, last: v, en };
    }
    cur.emph = kind === "emph";
  }
  flush();
  return joinKiloGram(out);
}

/**
 * "1 கிலோ 900 கிராம்", "one kilo nine hundred grams", "2 kilo 300" = one weight in kilos (1.9, 2.3).
 * Without this the kilos and the grams were read as two weights and the grams won (0.9 kg).
 * The grams join when a gram word follows them, or when they are 100-999 with no other unit after
 * ("ரெண்டு கிலோ முன்னூறு"). The kilo word stays after the number, so callers still see the unit.
 */
function joinKiloGram(tokens) {
  const isWordUnit = (t, u) => t?.type === "word" && UNIT_WORDS[t.w] === u;
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = tokens[i];
    const kilo = tokens[i + 1];
    if (n.type === "number" && Number.isInteger(n.v) && n.v >= 0 && n.v <= 10 && isWordUnit(kilo, "kg")) {
      let j = i + 2;
      if (tokens[j]?.type === "word" && (tokens[j].w === "and" || tokens[j].w === "உம்")) j++;
      const g = tokens[j];
      if (g?.type === "number" && Number.isInteger(g.v) && g.v >= 1 && g.v <= 999) {
        const gramWord = isWordUnit(tokens[j + 1], "g");
        const otherUnit = !gramWord && tokens[j + 1]?.type === "word" && UNIT_WORDS[tokens[j + 1].w];
        if (gramWord || (g.v >= 100 && !otherUnit)) {
          const end = gramWord ? tokens[j + 1].end : g.end;
          out.push({ type: "number", v: n.v + g.v / 1000, start: n.start, end });
          out.push({ ...kilo, start: end, end });
          i = gramWord ? j + 1 : j;
          continue;
        }
      }
    }
    out.push(n);
  }
  return out;
}

/** All numbers in a text, e.g. for tests: "தொண்ணூற்றெட்டு புள்ளி நாலு" -> [98.4]. */
export const numbersIn = (text) => tokenize(text).filter((t) => t.type === "number").map((t) => t.v);

// ---------------------------------------------------------------- fields

const isNumeric = (f) => f.type === "integer" || f.type === "number";

function cueMatches(word, cue) {
  const c = stripVirama(norm(cue));
  if (word.startsWith(c)) return true;
  if (c.length >= 5 && word.includes(c)) return true;
  return soundsLike(word, c);
}

// ---- Whisper spelling slips (offline voice): compare Tamil words by sound.
// Whisper often writes காய்சல் for காய்ச்சல், மாதிரை for மாத்திரை, கண்மங்களா for கண் மங்கலா:
// letters that sound alike are folded together, doubled consonants made single, long vowels short.
const TAMIL = /[\u0B80-\u0BFF]/;
const FOLD = [
  [/[ணந]/g, "ன"], [/[ளழ]/g, "ல"], [/ற/g, "ர"], [/[ஜஷஸ]/g, "ச"], [/ஹ/g, "க"],
  [/ீ/g, "ி"], [/ூ/g, "ு"], [/ே/g, "ெ"], [/ோ/g, "ொ"], [/ை/g, "ெ"],
  [/ஈ/g, "இ"], [/ஊ/g, "உ"], [/ஏ/g, "எ"], [/ஓ/g, "ஒ"], [/ஐ/g, "எ"],
];
export function foldTamil(s) {
  let t = s;
  for (const [re, to] of FOLD) t = t.replace(re, to);
  return t.replace(/([\u0B95-\u0BB9])்\1/g, "$1").replace(/்$/, ""); // த்த -> த
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** A Tamil word that starts like the cue once folded, allowing one slip (two for long cues). */
function soundsLike(word, cue) {
  if (!TAMIL.test(cue) || !TAMIL.test(word)) return false;
  // Never for answer words: "தெரியுமுங்க" (knows) is not "தெரியல" (don't know).
  const answer = (x) => [...UNKNOWN_PREFIX, ...NEG_PREFIX, ...YES_PREFIX].some((p) => x.startsWith(p));
  if (answer(cue) || answer(word)) return false;
  // Field words are nouns: a verb ("வலிக்குது" hurts, "வந்துச்சு") is never matched by sound ("வலிப்பு" fits).
  if ([...YES_SUFFIX, ...NEG_SUFFIX].some((x) => word.endsWith(x))) return false;
  const c = foldTamil(cue), w = foldTamil(word);
  if (c.length < 4) return false; // short cues (கீழ், வலி) only match as written
  if (w.startsWith(c)) return true;
  if (c.length < 5) return false; // a one-letter slip on a short word is another word ("வாட்டி" times vs "வாட்டர்")
  const max = c.length >= 8 ? 2 : 1;
  for (const L of [c.length - 1, c.length, c.length + 1]) if (L > 0 && L <= w.length && editDistance(w.slice(0, L), c) <= max) return true;
  return false;
}

const CUE_FILLER = new Set(["ரொம்ப", "கொஞ்சம்", "அதிகமா", "லேசா", "very", "a", "little", "lot", "severe", "bad"]);

/** A cue as words: "stomach pain" -> ["stomach", "pain"]. */
const cueWords = (cue) => norm(cue).split(/\s+/).filter(Boolean);

/** Length of a cue said at words[i] (0 = not said). Multi-word cues ("blood pressure") must match word by word. */
function cueLenAt(words, i, cue) {
  const parts = cueWords(cue);
  if (parts.length === 1) return words[i] && cueMatches(words[i], parts[0]) ? stripVirama(parts[0]).length : 0;
  let j = i;
  for (let k = 0; k < parts.length; k++, j++) {
    if (k > 0 && CUE_FILLER.has(words[j])) j++; // "வயிறு ரொம்ப வலிக்குது", "stomach very painful"
    const w = words[j];
    if (!w || !(w === parts[k] || (parts[k].length >= 3 && w.startsWith(stripVirama(parts[k]))) || soundsLike(w, parts[k]))) return 0;
  }
  return parts.join(" ").length + parts.length; // a phrase beats any one of its words
}

/**
 * Fields named at words[i]. The longest matching cue wins: "வலிப்பு" (fits) is not "வலி" (pain),
 * "blood pressure" is not "blood". Returns {fields, span} (span = words the cue covers).
 * A weak cue (voice_weak_cues, e.g. "tablet") does not count right after another field's cue
 * ("calcium tablet" is about calcium, not iron).
 */
/** Words that name a field; a choice field with voice_options_alone is also named by its options ("private hospital"). */
const allCues = (f) => [...(f.voice_cues ?? []), ...(f.voice_options_alone ? f.options.flatMap((o) => o.voice_cues ?? []) : [])];

/** Weak cue: names the field only when no other field's cue sits right next to it ("calcium tablet", "government scheme"). */
const isWeak = (f, c) => f.voice_weak_cues?.includes(c) || (f.voice_options_alone && !(f.voice_cues ?? []).includes(c));

function fieldsAt(words, i, fields) {
  let best = 0;
  let span = 1;
  let hits = [];
  for (const f of fields) {
    let len = 0;
    let sp = 1;
    for (const c of allCues(f)) {
      const l = cueLenAt(words, i, c);
      if (!l) continue;
      if (isWeak(f, c) && [i - 1, i + 1].some((j) => j >= 0 && fields.some((g) => g !== f && allCues(g).some((gc) => !isWeak(g, gc) && cueLenAt(words, j, gc))))) continue;
      if (l > len) (len = l), (sp = cueWords(c).length);
    }
    if (!len) continue;
    if (len > best) (best = len), (span = sp), (hits = [f]);
    else if (len === best) hits.push(f);
  }
  return { fields: hits, span };
}
const fieldsForWordAt = (words, i, fields) => fieldsAt(words, i, fields).fields;

/** Clause around token i: stops at punctuation, and in English at "and" / "but". */
function clauseBounds(tokens, i) {
  const stop = (t) => t.type === "punct" || (t.type === "word" && ["and", "but"].includes(t.w));
  let lo = i;
  while (lo > 0 && !stop(tokens[lo - 1])) lo--;
  let hi = i;
  while (hi < tokens.length - 1 && !stop(tokens[hi + 1])) hi++;
  return [lo, hi];
}

/** Which option of a choice field was said near token i (nearest option cue wins). */
function optionNear(field, tokens, words, i) {
  const [lo, hi] = clauseBounds(tokens, i);
  const from = Math.max(lo, i - 5);
  const to = Math.min(hi, i + 6);
  let best = null;
  for (let k = from; k <= to; k++) {
    for (const o of field.options) {
      const hit = (o.voice_cues ?? []).some((c) => (tokens[k].type === "number" ? String(tokens[k].v) === c : cueLenAt(words, k, c) > 0));
      if (hit && (!best || Math.abs(k - i) < Math.abs(best.k - i))) best = { o, k };
    }
  }
  return best;
}

/** Unit said right after a number (up to 2 words), e.g. "டிகிரி செல்சியஸ்" -> C. Returns {unit, end}. */
function unitAfter(tokens, i) {
  let unit = null;
  let end = tokens[i].end;
  for (let j = i + 1; j <= i + 2 && j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type !== "word") break;
    const u = UNIT_WORDS[t.w];
    if (!u) break;
    if (!unit || unit === "deg") unit = u;
    end = t.end;
  }
  return { unit, end };
}

/** Convert a spoken number for a field; null when it does not fit (type or range). */
export function convertFor(field, v, unit) {
  let x = v;
  if (field.unit === "kg") {
    if (unit === "g" || (unit !== "kg" && x >= 300)) x = x / 1000;
  } else if (field.unit === "F") {
    if (unit === "C" || (unit !== "F" && x >= 30 && x <= 45)) x = Math.round((x * 9) / 5 * 10 + 320) / 10;
  }
  if (field.type === "integer" && !Number.isInteger(x)) return null;
  if (field.min !== undefined && x < field.min) return null;
  if (field.max !== undefined && x > field.max) return null;
  if (field.decimals !== undefined) x = Number(x.toFixed(field.decimals));
  return x;
}

function applyPolarity(field, pol, problemSaid) {
  if (field.voice_polarity === "inverse" && pol !== "unknown" && !problemSaid) return pol === "yes" ? "no" : "yes";
  return pol;
}

const hasProblemWord = (words) => words.some((w) => PROBLEM_STEMS.some((p) => w.includes(p)));

function emptyResult(fields) {
  return { values: Object.fromEntries(fields.map((f) => [f.key, null])), snippets: {}, needs_review: [], engine: "rules" };
}

/**
 * Fill the fields of one section from a transcript.
 * @param fields template fields of the section (worker_only / auto are skipped)
 */
export function parseSection(transcript, fields) {
  const usable = fields.filter((f) => !f.worker_only && !f.auto);
  const res = emptyResult(usable);
  // A number that is itself a cue word ("108" = ambulance) is read as a word.
  const numberCues = new Set(usable.filter((f) => !isNumeric(f)).flatMap((f) => (f.voice_cues ?? []).filter((c) => /^\d+$/.test(c))));
  const tokens = tokenize(transcript).map((t) => (t.type === "number" && numberCues.has(String(t.v)) ? { type: "word", w: String(t.v), start: t.start, end: t.end } : t));
  const words = tokens.map((t) => (t.type === "word" ? t.w : ""));

  const set = (field, value, start, end) => {
    res.values[field.key] = value;
    res.snippets[field.key] = transcript.slice(start, end).trim();
  };

  let openYN = []; // yes/no cues waiting for a polarity word
  let numCue = null; // numeric cue waiting for a number: {field, idx, start}
  let pending = []; // numbers waiting for a cue that comes after them: {v, unit, idx, start, end}
  let lastAssigned = null; // {field, idx, start}
  const consumedCue = new Set();
  const inPhrase = new Set();
  const JOINERS = new Set(["மற்றும்", "அப்புறம்", "அதோட", "and", "also", "or", "அல்லது", "ஒண்ணும்", "ஒன்னும்", "ஒன்றும்", "எதுவும்", "ஏதும்", "இன்னும்", "இன்னுமே", "still", "yet"]);
  // Echo word (Madurai and spoken Tamil): "ஜன்னி கின்னி", "ரத்தம் கித்தம்", "காய்ச்சல் கீய்ச்சல்".
  const isEcho = (k) => k > 0 && /^(கி|கீ)/.test(words[k]) && words[k - 1].length >= 3 && words[k].slice(-2) === words[k - 1].slice(-2);
  const answerReaches = (a, b) => {
    let strangers = 0, comma = false;
    for (let k = a + 1; k < b; k++) {
      if (tokens[k].type === "punct") comma = true;
      else if (tokens[k].type === "word" && !tokens[k].particle && words[k].length > 2 && !inPhrase.has(k) && !CUE_FILLER.has(words[k]) && !JOINERS.has(words[k]) && !isEcho(k) && !PROBLEM_STEMS.some((p) => words[k].startsWith(p)) && !usable.some((f) => allCues(f).some((c) => cueLenAt(words, k, c)))) strangers++;
    }
    return strangers <= (comma ? 0 : 1);
  };
  const strangerBetween = (a, b) => {
    for (let k = a + 1; k < b; k++) {
      if (tokens[k].type !== "word" || inPhrase.has(k) || CUE_FILLER.has(words[k]) || JOINERS.has(words[k]) || isEcho(k)) continue;
    if (PROBLEM_STEMS.some((p) => words[k].startsWith(p))) continue; // "பால் குறைவா குடிக்குது"
      if (!usable.some((f) => allCues(f).some((c) => cueLenAt(words, k, c)))) return true; // weak cues count too
    }
    return false;
  };
  const usedNumber = new Set(); // numbers already taken as the second of a pair (BP 150 by 100)
  // A field said as the number right after another one: bp_diastolic after bp_systolic ("150 by 100", "150/100").
  const PAIR_LINK = new Set(["by", "over", "/", "upon", "on", "பை", "பாய்", "slash", "-"]); // "பாய்": Tamil Whisper's "by"
  const follow = (field, i) => {
    const second = usable.find((g) => g.voice_follows === field.key);
    if (!second) return;
    for (let k = i + 1; k < Math.min(tokens.length, i + 4); k++) {
      const t = tokens[k];
      if (t.type === "number") {
        const x = convertFor(second, t.v, null);
        if (x !== null) {
          set(second, x, tokens[i].start, t.end);
          usedNumber.add(k);
        }
        return;
      }
      if (!(t.type === "word" && PAIR_LINK.has(t.w))) return;
    }
  };

  const nextCueIdx = (i) => {
    // skip count words and units; return index of the next word token
    for (let j = i + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (t.type === "punct") return -1;
      if (t.type !== "word") return -1;
      if (COUNT_WORDS.has(t.w) || UNIT_WORDS[t.w]) continue;
      return j;
    }
    return -1;
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    if (t.type === "number") {
      if (usedNumber.has(i)) continue;
      const { unit, end: endWithUnit } = unitAfter(tokens, i);
      // 1) the very next word names a field: "ரெண்டு பேட்", "three meals"
      const j = nextCueIdx(i);
      const ahead = j >= 0 ? fieldsForWordAt(words, j, usable).filter(isNumeric) : [];
      const aheadFit = ahead.map((f) => [f, convertFor(f, t.v, unit)]).find(([, x]) => x !== null);
      // The cue after wins when only count words sit between ("மூணு தடவை சாப்பிடுறாங்க"), or when no
      // earlier cue fits. With a unit in between ("எடை இரண்டரை கிலோ வெப்பநிலை"), the earlier cue wins.
      const onlyCountWordsBetween = j >= 0 && tokens.slice(i + 1, j).every((x) => COUNT_WORDS.has(x.w));
      const behindFits = numCue && i - numCue.idx <= 6 && convertFor(numCue.field, t.v, unit) !== null;
      if (aheadFit && (onlyCountWordsBetween || !behindFits)) {
        set(aheadFit[0], aheadFit[1], t.start, tokens[j].end);
        lastAssigned = { field: aheadFit[0], idx: i, start: t.start };
        follow(aheadFit[0], i);
        consumedCue.add(j);
        numCue = null;
        continue;
      }
      // 2) a field named just before: "எடை இரண்டரை கிலோ"
      if (numCue && i - numCue.idx <= 6) {
        const x = convertFor(numCue.field, t.v, unit);
        if (x !== null) {
          set(numCue.field, x, numCue.start, endWithUnit);
          lastAssigned = { field: numCue.field, idx: i, start: numCue.start };
          follow(numCue.field, i);
          numCue = null;
          continue;
        }
      }
      // 3) the unit alone says which field: "2.6 kg", "98 டிகிரி"
      if (unit) {
        const byUnit = usable.find((f) => (unit === "kg" || unit === "g" ? f.unit === "kg" : f.unit === "F") && convertFor(f, t.v, unit) !== null);
        if (byUnit) {
          set(byUnit, convertFor(byUnit, t.v, unit), t.start, endWithUnit);
          lastAssigned = { field: byUnit, idx: i, start: t.start };
          continue;
        }
      }
      // 4) wait for a cue after it: "மூணு தடவை சாப்பிடுறாங்க"
      pending.push({ v: t.v, unit, idx: i, start: t.start, end: endWithUnit });
      continue;
    }

    if (t.type === "punct") openYN = openYN.filter((o) => !o.en); // an English question does not wait past its sentence
    if (t.type !== "word") continue;
    const w = t.w;
    let pol = polarityOf(w, words[i + 1], words[i + 2]);
    if (pol === "unknown" && ["number", "நம்பர்", "நம்பர"].includes(words[i - 1])) pol = "no"; // "108 நம்பர் தெரியாது": doesn't know the number

    // Self-correction right after a number: "ரெண்டு கிலோ இல்ல இல்ல ரெண்டே முக்கால்"
    const isCorrection = CORRECTION.has(w) || (pol === "no" && !openYN.length && lastAssigned && i - lastAssigned.idx <= 3 && !fieldsForWordAt(words, i, usable).length);
    if (isCorrection && lastAssigned) {
      numCue = { field: lastAssigned.field, idx: i, start: lastAssigned.start };
      continue;
    }

    if (inPhrase.has(i)) {
      // A later word of a cue phrase ("blood pressure") is not a new cue, but its ending can still
      // answer: "வயிறு வலிக்குது" (stomach hurts), "moochu vaanguthu".
      if (pol && openYN.length && !inPhrase.has(i + 1)) {
        for (const o of openYN) set(o.field, applyPolarity(o.field, pol, hasProblemWord(words.slice(o.idx, i + 1))), o.start, t.end);
        openYN = [];
      }
      continue;
    }
    const at = consumedCue.has(i) ? { fields: [], span: 1 } : fieldsAt(words, i, usable);
    const cueFields = at.fields;
    for (let k = 1; k < at.span; k++) inPhrase.add(i + k);
    for (const f of cueFields) {
      if (f.type === "choice") {
        const hit = optionNear(f, tokens, words, i);
        if (hit) {
          const a = Math.min(i, hit.k);
          const b = Math.max(i + at.span - 1, hit.k);
          set(f, hit.o.value, tokens[a].start, tokens[b].end);
        }
        continue;
      }
      if (isNumeric(f)) {
        // A number said before the cue counts only in the same clause, and not when a fitting number follows
        // ("TT 1 given and she eats 3 times", "8th month and blood level 9.6").
        const [clo] = clauseBounds(tokens, i);
        const after = tokens.slice(i + 1, i + 4).find((x) => x.type === "number");
        const afterFits = after && convertFor(f, after.v, null) !== null;
        const p = afterFits ? null : [...pending].reverse().find((p) => i - p.idx <= 4 && p.idx >= clo && convertFor(f, p.v, p.unit) !== null);
        if (p) {
          set(f, convertFor(f, p.v, p.unit), p.start, t.end);
          lastAssigned = { field: f, idx: i, start: p.start };
          follow(f, p.idx);
          pending = pending.filter((q) => q !== p);
        } else {
          numCue = { field: f, idx: i, start: t.start };
        }
      } else if (f.type === "yes_no") {
        const [clo, chi] = clauseBounds(tokens, i);
        const clauseWords = words.slice(Math.max(clo, i - 4), Math.min(chi, i + 5) + 1).filter(Boolean);
        if (ENGLISH_WORD.test(w) && clauseWords.every((x) => ENGLISH_WORD.test(x) || /^[/\-]$/.test(x))) {
          // English: look around the cue word for the answer (English words only; Tamil answers
          // nearby may belong to another question, e.g. "சீழ் இல்லை BCG போட்டாச்சு").
          const [lo, hi] = clauseBounds(tokens, i);
          const win = words.slice(Math.max(lo, i - 7), Math.min(hi, i + 5) + 1).filter((x) => ENGLISH_WORD.test(x));
          let p = null;
          for (let k = 0; k < win.length; k++) {
            const q = polarityOf(win[k], win[k + 1], win[k + 2]);
            if (q === "unknown") { p = "unknown"; break; }
            if (q === "no") p = "no";
          }
          // "Temperature is normal", "Stomach is fine": no sign (only for danger signs; "baby movements are normal" = yes).
          if (!p && f.voice_normal_means && win.some((x) => x === "normal" || x === "fine")) p = f.voice_normal_means;
          // English names a sign without "no"/"not": it is there ("She has fever", "Fits came").
          if (!p && (win.some((x) => EN_YES.has(x)) || win.length >= 2)) p = "yes";
          if (p) {
            const s = tokens[Math.max(0, i - 3)].start;
            const e = tokens[Math.min(tokens.length - 1, i + 4)].end;
            set(f, applyPolarity(f, p, hasProblemWord(win)), Math.min(s, t.start), e);
            continue;
          }
        }
        // A Tamil question still open with an unknown word after it ("வலிப்பு வந்துத்து", a verb Whisper
        // misspelt) is not answered by a later "இல்லை": that answer belongs to the next question.
        if (!ENGLISH_WORD.test(w)) openYN = openYN.filter((o) => o.en || o.field === f || !strangerBetween(o.idx, i));
        // "மூணு நாளா காய்ச்சல்" (fever for three days): a duration before a sign means she has it.
        if (!ENGLISH_WORD.test(w) && /^(நாளா|நாட்களா|வாரமா|மாசமா)/.test(words[i - 1] ?? "")) {
          set(f, applyPolarity(f, "yes", false), tokens[i - 1].start, t.end);
          continue;
        }
        if (!openYN.some((o) => o.field === f)) openYN.push({ field: f, idx: i, start: t.start, en: ENGLISH_WORD.test(w) });
      }
    }

    if (pol && openYN.length) {
      // Tamil: the answer must be near its question: at most one unknown word between, none across a comma
      // ("baby movement..., ..., overall நல்லா இருக்காங்க" is not about the baby).
      openYN = openYN.filter((o) => o.en || answerReaches(o.idx, i));
      for (const o of openYN) {
        const between = words.slice(o.idx, i + 1);
        set(o.field, applyPolarity(o.field, pol, hasProblemWord(between)), o.start, t.end);
      }
      openYN = [];
    }
  }
  return res;
}

/** Fill one field (the worker tapped the mic on that field). Last value said wins. */
export function parseField(transcript, field) {
  const res = emptyResult([field]);
  const tokens = tokenize(transcript);
  const words = tokens.map((t) => (t.type === "word" ? t.w : ""));
  if (isNumeric(field)) {
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "number") continue;
      const x = convertFor(field, tokens[i].v, unitAfter(tokens, i).unit);
      if (x !== null) {
        res.values[field.key] = x;
        res.snippets[field.key] = transcript.slice(tokens[i].start, tokens[i].end);
      }
    }
  } else if (field.type === "yes_no") {
    for (let i = 0; i < words.length; i++) {
      const p = polarityOf(words[i], words[i + 1]);
      if (p) {
        res.values[field.key] = applyPolarity(field, p, hasProblemWord(words));
        res.snippets[field.key] = transcript.slice(tokens[i].start, tokens[i].end);
      }
    }
    if (!res.values[field.key] && words.some((w) => EN_YES.has(w))) res.values[field.key] = applyPolarity(field, "yes", hasProblemWord(words));
  } else if (field.type === "text") {
    const v = transcript.trim().slice(0, field.max_len ?? 200);
    if (v) {
      res.values[field.key] = v;
      res.snippets[field.key] = v;
    }
  }
  return res;
}
