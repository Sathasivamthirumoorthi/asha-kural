// Offline speech-to-text: OpenAI Whisper running on the phone, in the browser (Transformers.js).
//
// - "turbo": whisper-large-v3-turbo, q4f16 on WebGPU (~565 MB). Best Tamil; for phones with WebGPU
//   + 16-bit float shaders (e.g. Samsung S23 / Snapdragon 8 Gen 2).
// - "small": whisper-small, 8-bit on CPU/WASM (~250 MB). Default on phones: phone GPUs can stop
//   mid-run with the turbo model (seen on the S23), and small has much better Tamil than base.
// - "base": whisper-base, 8-bit on CPU/WASM (~80 MB). Any phone; weaker Tamil.
// - "tamil": whisper-small fine-tuned on Tamil by IIT Madras (vasista22/whisper-tamil-small,
//   Apache-2.0), 8-bit on CPU/WASM (~293 MB). Best for Tamil speech on every device: on our
//   168 synthetic clips the rules filled 66% of fields from its text vs 39% (small) and 44%
//   (turbo, 20 clips). Tamil only, cannot translate. Our 8-bit conversion is hosted on Hugging Face
//   (Sathasivam16/whisper-tamil-small-ONNX); a server copy under /models/<id>/ is used first.
// CPU models run in a worker (whisper_worker.js), on several cores when the page is
// cross-origin isolated (server headers COOP/COEP).
// The library and ONNX Runtime are served by our own server (frontend/vendor), and the model is
// stored in the browser's Cache API after the first download, so it all works in airplane mode.
// Model files come from our server (/models/, if present) or else from huggingface.co.

import { unloadFg } from "./fg_extract.js";

const LIB_URL = new URL("../vendor/transformers/transformers.min.js", import.meta.url).href;
const ORT_PATH = new URL("../vendor/ort/", import.meta.url).href;

export const MODELS = {
  tamil: {
    id: "Sathasivam16/whisper-tamil-small-ONNX",
    label: "Tamil Whisper small (IIT Madras)",
    device: "wasm",
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    files: ["onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"],
    sizeMB: 293,
    tamilOnly: true,
  },
  // Same Tamil model with 4-bit weights: about 0.3 GB less memory, for phones with less than 6 GB RAM.
  tamil4: {
    id: "Sathasivam16/whisper-tamil-small-ONNX",
    label: "Tamil Whisper small, light (IIT Madras)",
    device: "wasm",
    dtype: { encoder_model: "q4", decoder_model_merged: "q4" },
    files: ["onnx/encoder_model_q4.onnx", "onnx/decoder_model_merged_q4.onnx"],
    sizeMB: 207,
    tamilOnly: true,
  },
  turbo: {
    id: "onnx-community/whisper-large-v3-turbo",
    label: "Whisper large-v3-turbo (accurate)",
    device: "webgpu",
    dtype: { encoder_model: "q4f16", decoder_model_merged: "q4f16" },
    files: ["onnx/encoder_model_q4f16.onnx", "onnx/decoder_model_merged_q4f16.onnx"],
    sizeMB: 565,
  },
  small: {
    id: "onnx-community/whisper-small",
    label: "Whisper small (balanced)",
    device: "wasm",
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    files: ["onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"],
    sizeMB: 250,
  },
  base: {
    id: "onnx-community/whisper-base",
    label: "Whisper base (light)",
    device: "wasm",
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    files: ["onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"],
    sizeMB: 80,
  },
};

const PREF_KEY = "asha-saathi-voice-model";
// Phone GPUs (WebGPU on Android) can stop mid-run ("Device is lost"). Remember it, so the phone
// stops trying the GPU model and uses the light CPU model, which is downloaded as a backup.
const GPU_FAIL_KEY = "asha-saathi-gpu-failed";
export const BACKUP = "base";
const LANG = { "ta-IN": "tamil", "en-IN": "english", "hi-IN": "hindi" };
const CACHE_NAME = "transformers-cache";

let lib = null;
const pipelines = {};

async function getLib() {
  if (lib) return lib;
  lib = await import(/* @vite-ignore */ LIB_URL);
  lib.env.backends.onnx.wasm.wasmPaths = ORT_PATH; // our own copy: no CDN, works offline
  lib.env.localModelPath = "/models/"; // a path, not a full URL
  lib.env.allowLocalModels = true;
  lib.env.allowRemoteModels = true; // falls back to huggingface.co when our server has no copy
  lib.env.useBrowserCache = true; // keep the model on the phone for offline use
  return lib;
}

/** Which model this device can run well. */
export async function deviceInfo() {
  const mobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad/i.test(navigator.userAgent);
  const info = { webgpu: false, f16: false, memoryGB: navigator.deviceMemory ?? null, mobile, cores: navigator.hardwareConcurrency ?? null, isolated: Boolean(globalThis.crossOriginIsolated) };
  try {
    // Phones never use the GPU model, and asking a phone's GPU (WebGPU) can hang or crash Chrome on
    // some Samsung phones: ask only on computers.
    const adapter = !mobile && navigator.gpu && (await navigator.gpu.requestAdapter());
    if (adapter) {
      info.webgpu = true;
      info.f16 = adapter.features.has("shader-f16");
      info.gpu = adapter.info?.vendor ?? "";
    }
  } catch {
    /* no WebGPU */
  }
  // Turbo needs ~1.5 GB while running: a phone with less than 6 GB RAM would kill the tab.
  const enoughMemory = info.memoryGB == null || info.memoryGB >= 6;
  info.gpuFailed = gpuFailed();
  info.tamil = await tamilAvailable();
  // Phones: CPU "small" (phone GPUs can stop mid-run). Computers with a good GPU: "turbo".
  const smallFits = info.memoryGB == null || info.memoryGB >= 4;
  // Chrome says 4 for phones with 4 to 7 GB RAM: they get the 4-bit Tamil model (0.9 GB instead of
  // 1.0 GB while running, 207 MB download instead of 293 MB, same accuracy on our voice clips).
  const lowMemory = info.memoryGB != null && info.memoryGB <= 4;
  // A Tamil model already on the phone always wins: offline there is no way to fetch the other one.
  const [has8, has4] = [await isDownloaded("tamil"), await isDownloaded("tamil4")];
  const tamilKey = has4 && (lowMemory || !has8) ? "tamil4" : has8 ? "tamil" : lowMemory ? "tamil4" : "tamil";
  if (info.tamil && smallFits) info.recommended = tamilKey;
  else if (!mobile && info.webgpu && info.f16 && enoughMemory && !info.gpuFailed) info.recommended = "turbo";
  else info.recommended = smallFits ? "small" : "base";
  return info;
}

let tamilOnServer = null;
/** The Tamil model is on this phone already, our server has a copy, or it can come from Hugging Face. */
export async function tamilAvailable() {
  if ((await isDownloaded("tamil")) || (await isDownloaded("tamil4"))) return true;
  tamilOnServer ??= fetch(`/models/${MODELS.tamil.id}/config.json`, { method: "HEAD", cache: "no-store" })
    .then((r) => r.ok)
    .catch(() => false);
  return (await tamilOnServer) || navigator.onLine; // online: downloaded from huggingface.co
}

export function gpuFailed() {
  try {
    return Boolean(localStorage.getItem(GPU_FAIL_KEY));
  } catch {
    return false;
  }
}

/** Forget a GPU failure (button "Try the accurate model again"); takes effect after a reload. */
export function clearGpuFailure() {
  try {
    localStorage.removeItem(GPU_FAIL_KEY);
  } catch {
    /* ignore */
  }
}

const isGpuError = (err) => /device is lost|devicelost|mapasync|gpubuffer|webgpu|ortrun/i.test(String(err?.message ?? err));

export function preferredModel() {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v in MODELS ? v : null; // "tamil" chosen where the server lacks it: chosenModel() checks
  } catch {
    return null;
  }
}

export function setPreferredModel(v) {
  try {
    if (v) localStorage.setItem(PREF_KEY, v);
    else localStorage.removeItem(PREF_KEY);
  } catch {
    /* private mode: auto choice next time */
  }
}

export async function chosenModel() {
  const p = preferredModel();
  if (p && !MODELS[p]?.tamilOnly) return p;
  if (p && (await tamilAvailable())) return p;
  return (await deviceInfo()).recommended;
}

/** True when the model's big files are already stored on this device (works offline). */
export async function isDownloaded(key) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const urls = (await cache.keys()).map((r) => r.url);
    return MODELS[key].files.every((f) => urls.some((u) => u.includes(MODELS[key].id) && u.endsWith(f)));
  } catch {
    return false;
  }
}

/**
 * Make sure the runtime files are in the service worker's offline cache (the SW stores what it
 * fetches). The ONNX Runtime .wasm may first be fetched by a worker before the SW controls the page.
 */
export async function warmOfflineFiles() {
  const files = [LIB_URL, `${ORT_PATH}ort-wasm-simd-threaded.asyncify.mjs`, `${ORT_PATH}ort-wasm-simd-threaded.asyncify.wasm`];
  try {
    // `ready` never resolves when no service worker could register (insecure address, blocked):
    // never let that hold the download screen at 100% forever.
    await Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 5000))]);
    await Promise.all(files.map((u) => fetch(u).then((r) => r.ok && r.arrayBuffer())));
  } catch {
    /* offline already: they were stored earlier */
  }
}

/** Load (and on first use download) a model. onProgress({file, progress, loaded, total}). */
export function loadWhisper(key, onProgress = () => {}) {
  if (MODELS[key].device === "wasm") return loadInWorker(key, onProgress);
  pipelines[key] ??= (async () => {
    const L = await getLib();
    try {
      await navigator.storage?.persist?.(); // ask the browser not to clear the model when space is low
    } catch {
      /* not supported */
    }
    const m = MODELS[key];
    const asr = await L.pipeline("automatic-speech-recognition", m.id, { device: m.device, dtype: m.dtype, progress_callback: onProgress });
    await warmOfflineFiles();
    return asr;
  })();
  pipelines[key].catch(() => delete pipelines[key]); // allow a retry
  return pipelines[key];
}

/** Decode a recorded Blob / ArrayBuffer to 16 kHz mono Float32Array (what Whisper expects), max 60 s (read in 30 s chunks). */
const MAX_CLIP_SECONDS = 60;
export async function toMono16k(data) {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const ch = audio.getChannelData(0);
    return ch.length > 16000 * MAX_CLIP_SECONDS ? ch.slice(0, 16000 * MAX_CLIP_SECONDS) : ch;
  } finally {
    ctx.close();
  }
}

// "translate" = English text out (for the FunctionGemma gap-filler). large-v3-turbo cannot translate.
const taskFor = (key, task) => (task === "translate" && key !== "turbo" && !MODELS[key].tamilOnly ? "translate" : "transcribe");

async function run(key, audio16k, lang, task) {
  const asr = await loadWhisper(key);
  const t0 = performance.now();
  const out = await asr(audio16k, { language: LANG[lang] ?? "tamil", task: taskFor(key, task), chunk_length_s: 30 });
  return { text: (out?.text ?? "").trim(), model: key, seconds: (performance.now() - t0) / 1000 };
}

/**
 * Speech -> text on the device. audio16k: Float32Array, 16 kHz mono (see toMono16k).
 * If the phone's GPU stops (WebGPU "Device is lost"), the same clip is done again on the CPU with
 * the light backup model, and the phone remembers to use the backup from now on.
 */
/** The model that will really write down this language: English mode with a Tamil-only model uses a general one. */
export async function voiceModelFor(lang, model) {
  const key = model ?? (await chosenModel());
  // English voice mode: the Tamil model writes English in Tamil letters; use a general model if stored.
  return MODELS[key].tamilOnly && lang !== "ta-IN" ? ((await otherModel()) ?? key) : key;
}

export async function transcribeOnDevice(audio16k, { lang = "ta-IN", model, task = "transcribe" } = {}) {
  const key = await voiceModelFor(lang, model);
  unloadFg(); // the offline AI and the voice model do not fit in a phone tab together
  if (MODELS[key].device === "wasm") return runInWorker(key, audio16k, lang, task);
  if (gpuBrokenHere) {
    // This page's runtime is broken since the GPU stopped: every clip goes to the worker.
    const k = await backupModel();
    return { ...(await runInWorker(k, audio16k, lang, task)), fellBack: true };
  }
  try {
    return await run(key, audio16k, lang, task);
  } catch (err) {
    if (MODELS[key].device !== "webgpu" || !isGpuError(err)) throw err;
    console.warn("WebGPU failed, using the CPU backup model in a worker", err);
    gpuBrokenHere = true;
    delete pipelines[key];
    try {
      localStorage.setItem(GPU_FAIL_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
    const k = await backupModel();
    if (!k) throw new Error("The phone's graphics chip stopped while running the accurate voice model. On Wi-Fi, open Offline voice and download Whisper small.");
    return { ...(await runInWorker(k, audio16k, lang, task)), fellBack: true };
  }
}

/**
 * Model for the offline AI's English (task "translate"): the one that heard her, unless it is
 * turbo (large-v3-turbo was not trained to translate), then the best CPU model here, or null.
 */
export async function translateModel(used) {
  if (used && used !== "turbo" && !MODELS[used]?.tamilOnly) return used;
  return backupModel();
}

/** The light model offered as the extra download for English voice when the main model is Tamil-only. */
export const ENGLISH_MODEL = "base";

/** A general (not Tamil-only) model already on this device, or null: what English voice uses offline. */
export async function englishModel() {
  return otherModel();
}

async function otherModel() {
  // Never turbo on a phone: it runs on the GPU in the page, which crashes phone Chrome.
  const mobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad/i.test(navigator.userAgent);
  for (const k of mobile ? ["small", "base"] : ["turbo", "small", "base"]) if (await isDownloaded(k)) return k;
  return null;
}

/** The best CPU model already on this device (small before base), or null. */
async function backupModel() {
  if (await isDownloaded("small")) return "small";
  if (await isDownloaded("base")) return "base";
  return null;
}

// ---- CPU runtime in a worker (see whisper_worker.js) ----
let gpuBrokenHere = false;
let worker = null;
let seq = 0;
const waiting = new Map();

function cpuWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./whisper_worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (e) => {
    const p = waiting.get(e.data.id);
    if (!p) return;
    if (e.data.progress) return p.onProgress?.(e.data.progress);
    waiting.delete(e.data.id);
    if (e.data.error) p.reject(new Error(e.data.error));
    else p.resolve(e.data);
  };
  worker.onerror = (e) => {
    for (const p of waiting.values()) p.reject(new Error(e.message || "voice worker failed"));
    waiting.clear();
    worker = null;
  };
  return worker;
}

/**
 * Free the voice model's memory (ends the worker; the files stay stored, the next clip reloads them).
 * Called before the offline AI loads: a phone tab cannot hold both, Chrome kills it ("Aw, Snap!").
 */
export function unloadWhisper() {
  if (!worker) return;
  worker.terminate();
  for (const p of waiting.values()) p.reject(new Error("voice model unloaded"));
  waiting.clear();
  worker = null;
  for (const k of Object.keys(workerLoads)) delete workerLoads[k];
}

function ask(msg, onProgress) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject, onProgress });
    cpuWorker().postMessage({ id, libUrl: LIB_URL, ortPath: ORT_PATH, ...msg });
  });
}

const workerLoads = {};
function loadInWorker(key, onProgress) {
  const m = MODELS[key];
  workerLoads[key] ??= (async () => {
    try {
      await navigator.storage?.persist?.();
    } catch {
      /* not supported */
    }
    const r = await ask({ type: "load", modelId: m.id, dtype: m.dtype }, onProgress);
    await warmOfflineFiles();
    return r;
  })();
  workerLoads[key].catch(() => delete workerLoads[key]);
  return workerLoads[key];
}

async function runInWorker(key, audio16k, lang, task) {
  const m = MODELS[key];
  const r = await ask({ type: "run", modelId: m.id, dtype: m.dtype, audio: audio16k, language: LANG[lang] ?? "tamil", task: taskFor(key, task) });
  return { text: r.text, model: key, seconds: r.seconds };
}
