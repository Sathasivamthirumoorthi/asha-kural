// Offline gap-filler for the pregnancy (ANC) form: FunctionGemma 270M, fine-tuned on synthetic
// English, Tamil, mixed Tamil-English and dialect visit sentences (bench/finetune.py, run 2,
// bench/README_tamil.md), running in the browser (Transformers.js, CPU). Weights
// are stored as 16-bit floats and computed in 32-bit (570 MB); 8-bit quantization broke this model.
//
// Hybrid: the rule parser runs first and its answers always win. FunctionGemma only fills the fields
// the rules left empty, every value it gives is shown as "check this", and a value is kept only when
// a cue word of that field was actually said (blocks answers it makes up, see bench/README.md).
// It reads her words as Whisper wrote them, in English or Tamil: no translation step. In Tamil it
// misreads some number words (BP, Hb, weight), so numbers from non-English text are dropped: the rules
// read Tamil numbers instead.
// The model is hosted on Hugging Face (Sathasivam16/functiongemma-anc-ta-ONNX; a server copy under
// /models/<id>/ is used first) and kept in the browser cache after the first download, so it works
// in airplane mode.

import { looksTanglish } from "./rules_parser.js";
import { validateValue } from "./validation.js";

// The weights are split in 3 files under 200 MB: Chromium will not keep one file over ~200 MB in
// the Cache API, and then the model would not work offline (bench/README.md).
export const FG_MODEL = {
  id: "Sathasivam16/functiongemma-anc-ta-ONNX", // run 2 (English + Tamil), on Hugging Face
  dtype: "q8", // file name only (model_quantized.onnx): weights are 16-bit, computed in 32-bit
  chunks: 3,
  files: ["onnx/model_quantized.onnx", "onnx/model_quantized.onnx_data", "onnx/model_quantized.onnx_data_1", "onnx/model_quantized.onnx_data_2"],
  sizeMB: 570,
};
export const FG_TEMPLATE = "anc_home_visit";
const TOOLS_URL = new URL("../assets/fg_anc_tools.json", import.meta.url).href;
const LIB_URL = new URL("../vendor/transformers/transformers.min.js", import.meta.url).href;
const ORT_PATH = new URL("../vendor/ort/", import.meta.url).href;
const ON_KEY = "asha-kural-fg-on";
const CACHE_NAME = "transformers-cache";
// Older copies (run 1, and run 2 before it moved to Hugging Face): removed from the cache once this one is in.
const OLD_IDS = ["asha/functiongemma-anc-ONNX/", "asha/functiongemma-anc-ta-ONNX/"];

// Extra words that name a field, for the guard only (not given to the rules parser): the model
// reads "வயிறு ரொம்ப வலிக்குது" (stomach hurts a lot) as abdominal pain, but no cue word matches it.
const FG_EXTRA_CUES = { abdominal_pain: ["வயிறு", "வயித்து", "வயிற்று", "வவுறு", "வவுத்து"] };

// ---------------------------------------------------------------- pure helpers (tested in Node)

const norm = (s) => String(s ?? "").normalize("NFC").toLowerCase();

/** Mostly English? Numbers from FunctionGemma are only kept from English text. */
export function isEnglish(text) {
  const letters = [...String(text)].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return false;
  // Tanglish ("kaichal illa") is Tamil in English letters: counted as Tamil.
  return letters.filter((c) => /[a-z]/i.test(c)).length / letters.length >= 0.8 && !looksTanglish(text);
}

/** The chat messages the model was trained with (same text as bench/anc_tools.mjs). */
export function promptMessages(tools, transcript) {
  return [
    { role: "developer", content: tools.developer },
    { role: "user", content: tools.user_prefix.replace("{t}", transcript) },
  ];
}

/** <start_function_call>call:name{key:<escape>value<escape>,num:12}<end_function_call> -> {key: "value"} */
export function parseCalls(text) {
  const values = {};
  for (const m of String(text).matchAll(/call:([\w.]+)\{([\s\S]*?)\}(?=<end_function_call>|$)/g)) {
    for (const p of m[2].matchAll(/(\w+):(?:<escape>([\s\S]*?)<escape>|([^,}]*))/g)) values[p[1]] = (p[2] ?? p[3] ?? "").trim();
  }
  return values;
}

function normalise(field, v) {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v).trim().toLowerCase();
  if (field.type === "yes_no") return { true: "yes", false: "no" }[s] ?? s;
  if (field.type === "choice") return s;
  if (field.type === "integer" || field.type === "number") {
    const n = Number(s.replace(/[^\d.\-]/g, ""));
    return Number.isFinite(n) && /\d/.test(s) ? n : null;
  }
  return null; // text fields are not asked of the model
}

/**
 * Was this field named? Its own cue words count; option words only when they name the field alone
 * (voice_options_alone: "private hospital"), not "no" / "1" of the TT dose. A field said as the second
 * number of a pair (voice_follows: diastolic in "BP 120 by 80") counts when the first one was named.
 */
export function cueSaid(field, transcript, fields = []) {
  const t = ` ${norm(transcript).replace(/[^\p{L}\p{M}\p{N}\s/-]/gu, " ")} `; // \p{M}: Tamil vowel signs
  const cues = [...(field.voice_cues ?? []), ...(FG_EXTRA_CUES[field.key] ?? []), ...(field.voice_options_alone ? field.options.flatMap((o) => o.voice_cues ?? []) : [])].map(norm).filter((c) => c.length >= 2);
  if (cues.some((c) => (/^[a-z0-9 -]+$/.test(c) ? t.includes(` ${c}`) : t.includes(c)))) return true;
  const first = field.voice_follows && fields.find((f) => f.key === field.voice_follows);
  return Boolean(first && cueSaid(first, transcript));
}

/**
 * Model output -> values for the fields of one section. Unknown keys, invalid values, values whose
 * field was never named and numbers read from Tamil are dropped (`dropped` says why, for the tools panel).
 */
export function readOutput(text, fields, transcript) {
  const raw = parseCalls(text);
  const values = {};
  const dropped = [];
  const english = isEnglish(transcript);
  for (const f of fields) {
    if (!(f.key in raw)) continue;
    const v = normalise(f, raw[f.key]);
    if (v === null) continue;
    if (validateValue(f, v)) dropped.push(`${f.key}=${v} (not allowed)`);
    else if (typeof v === "number" && !english) dropped.push(`${f.key}=${v} (number in Tamil: rules only)`);
    else if (!cueSaid(f, transcript, fields)) dropped.push(`${f.key}=${v} (not said)`);
    else values[f.key] = v;
  }
  return { values, dropped };
}

// ---------------------------------------------------------------- browser side

/**
 * Does this device have the memory? The model needs about 3.6 GB while it runs in the browser
 * (16-bit weights computed in 32-bit; measured on a laptop). A phone with less kills the tab
 * (Chrome "Aw, Snap!"). navigator.deviceMemory says 8 for 8 GB or more; phones without it (iPhone) no.
 */
export function fgFits() {
  const gb = globalThis.navigator?.deviceMemory;
  if (gb == null) return !(globalThis.navigator?.userAgentData?.mobile ?? /Android|iPhone|iPad/i.test(globalThis.navigator?.userAgent ?? ""));
  return gb >= 8;
}

export function fgEnabled() {
  if (!fgFits()) return false;
  try {
    return localStorage.getItem(ON_KEY) === "1";
  } catch {
    return false;
  }
}
export function setFgEnabled(on) {
  try {
    localStorage.setItem(ON_KEY, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

/** Is the model file in this browser's cache (works offline)? */
export async function fgDownloaded() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    const urls = keys.map((r) => r.url).filter((u) => u.includes(FG_MODEL.id));
    return FG_MODEL.files.every((f) => urls.some((u) => u.endsWith(f)));
  } catch {
    return false;
  }
}

/** Can this device get the model: already in the cache, our server has a copy, or online (Hugging Face). */
export async function fgAvailable() {
  if (await fgDownloaded()) return true;
  try {
    if ((await fetch(`/models/${FG_MODEL.id}/config.json`, { method: "HEAD", cache: "no-store" })).ok) return true;
  } catch {
    /* offline */
  }
  return navigator.onLine;
}

let toolsP = null;
const loadTools = () => (toolsP ??= fetch(TOOLS_URL).then((r) => r.json()));

let worker = null;
let seq = 0;
const waiting = new Map();
function fgWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./fg_worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (e) => {
    const p = waiting.get(e.data.id);
    if (!p) return;
    if (e.data.progress) return p.onProgress?.(e.data.progress);
    waiting.delete(e.data.id);
    if (e.data.error) p.reject(new Error(e.data.error));
    else p.resolve(e.data);
  };
  worker.onerror = (e) => {
    for (const p of waiting.values()) p.reject(new Error(e.message || "FunctionGemma worker failed"));
    waiting.clear();
    worker = null;
  };
  return worker;
}
/** Free the offline AI's memory (ends the worker; the files stay stored). See whisper.js unloadWhisper. */
export function unloadFg() {
  if (!worker) return;
  worker.terminate();
  for (const p of waiting.values()) p.reject(new Error("offline AI unloaded"));
  waiting.clear();
  worker = null;
}
function ask(msg, onProgress) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject, onProgress });
    fgWorker().postMessage({ id, libUrl: LIB_URL, ortPath: ORT_PATH, modelId: FG_MODEL.id, dtype: FG_MODEL.dtype, chunks: FG_MODEL.chunks, ...msg });
  });
}

/** Download (first time) and load the model. onProgress gets Transformers.js progress events. */
export async function loadFg(onProgress = () => {}) {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
  const r = await ask({ type: "load" }, onProgress);
  await dropOldModel();
  return r;
}

/** Free the space of the run-1 model (English only, 570 MB) once the new one is loaded. */
async function dropOldModel() {
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const req of await cache.keys()) if (OLD_IDS.some((id) => req.url.includes(`/models/${id}`))) await cache.delete(req);
  } catch {
    /* nothing to free */
  }
}

/**
 * Fill the gaps of one ANC section from her words (English, Tamil, mixed or Tanglish). Returns
 * {values, snippets, dropped, seconds, raw} or null when the section is not covered or nothing was said.
 */
export async function fgFillSection(sectionId, transcript, fields) {
  const tools = await loadTools();
  if (!tools.tools[sectionId] || !String(transcript ?? "").trim()) return null;
  const r = await ask({ type: "run", messages: promptMessages(tools, transcript), tools: tools.tools[sectionId] });
  const { values, dropped } = readOutput(r.text, fields, transcript);
  const snippets = Object.fromEntries(Object.keys(values).map((k) => [k, transcript.trim().slice(0, 120)]));
  return { values, snippets, dropped, seconds: r.seconds, raw: r.text };
}
