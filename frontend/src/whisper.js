// Offline speech-to-text: OpenAI Whisper running on the phone, in the browser (Transformers.js).
//
// - "turbo": whisper-large-v3-turbo, q4f16 on WebGPU (~565 MB). Best Tamil; for phones with WebGPU
//   + 16-bit float shaders (e.g. Samsung S23 / Snapdragon 8 Gen 2).
// - "base": whisper-base, 8-bit on CPU/WASM (~80 MB). Any phone; weaker Tamil.
// The library and ONNX Runtime are served by our own server (frontend/vendor), and the model is
// stored in the browser's Cache API after the first download, so it all works in airplane mode.
// Model files come from our server (/models/, if present) or else from huggingface.co.

const LIB_URL = new URL("../vendor/transformers/transformers.min.js", import.meta.url).href;
const ORT_PATH = new URL("../vendor/ort/", import.meta.url).href;

export const MODELS = {
  turbo: {
    id: "onnx-community/whisper-large-v3-turbo",
    label: "Whisper large-v3-turbo (accurate)",
    device: "webgpu",
    dtype: { encoder_model: "q4f16", decoder_model_merged: "q4f16" },
    files: ["onnx/encoder_model_q4f16.onnx", "onnx/decoder_model_merged_q4f16.onnx"],
    sizeMB: 565,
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
  const info = { webgpu: false, f16: false, memoryGB: navigator.deviceMemory ?? null };
  try {
    const adapter = navigator.gpu && (await navigator.gpu.requestAdapter());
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
  info.recommended = info.webgpu && info.f16 && enoughMemory ? "turbo" : "base";
  return info;
}

export function preferredModel() {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v in MODELS ? v : null;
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
  return preferredModel() ?? (await deviceInfo()).recommended;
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
async function warmOfflineFiles() {
  const files = [LIB_URL, `${ORT_PATH}ort-wasm-simd-threaded.asyncify.mjs`, `${ORT_PATH}ort-wasm-simd-threaded.asyncify.wasm`];
  try {
    await navigator.serviceWorker?.ready;
    await Promise.all(files.map((u) => fetch(u).then((r) => r.ok && r.arrayBuffer())));
  } catch {
    /* offline already: they were stored earlier */
  }
}

/** Load (and on first use download) a model. onProgress({file, progress, loaded, total}). */
export function loadWhisper(key, onProgress = () => {}) {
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

/** Decode a recorded Blob / ArrayBuffer to 16 kHz mono Float32Array (what Whisper expects), max 30 s. */
export async function toMono16k(data) {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const ch = audio.getChannelData(0);
    return ch.length > 16000 * 30 ? ch.slice(0, 16000 * 30) : ch;
  } finally {
    ctx.close();
  }
}

/** Speech -> text on the device. audio16k: Float32Array, 16 kHz mono (see toMono16k). */
export async function transcribeOnDevice(audio16k, { lang = "ta-IN", model } = {}) {
  const key = model ?? (await chosenModel());
  const asr = await loadWhisper(key);
  const t0 = performance.now();
  const out = await asr(audio16k, { language: LANG[lang] ?? "tamil", task: "transcribe", chunk_length_s: 30 });
  return { text: (out?.text ?? "").trim(), model: key, seconds: (performance.now() - t0) / 1000 };
}
