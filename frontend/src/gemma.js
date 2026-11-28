// On-device Gemma (offline AI): Gemma 4 E2B running in the browser with Transformers.js + WebGPU.
//
// - Speech -> text: Gemma's audio input (16 kHz mono float32, max 30 s), with Google's ASR prompt
//   (numbers as digits, which suits our rule parser).
// - Transcript -> form values: prompt for JSON, parse, validate. No guaranteed JSON in the browser,
//   so anything that does not parse or validate is dropped; every Gemma value is "check this".
// - Model: onnx-community/gemma-4-E2B-it-ONNX (Apache-2.0), q4f16, ~3.4 GB once, then cached by the
//   browser (Cache API) so it works offline.
import { validateValue } from "./validation.js";

export const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
export const MODEL_ID = "onnx-community/gemma-4-E2B-it-ONNX";

let lib = null;
let loaded = null;

export async function webgpuInfo() {
  if (!navigator.gpu) return { ok: false, reason: "WebGPU not available in this browser" };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: "No WebGPU adapter (GPU blocked or unsupported)" };
    const info = adapter.info ?? {};
    return { ok: true, vendor: info.vendor, architecture: info.architecture, maxBuffer: adapter.limits.maxBufferSize };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/** True when our own server has the model files (/models/<id>/...): no Hugging Face needed. */
async function localModelAvailable() {
  try {
    const r = await fetch(`/models/${MODEL_ID}/config.json`, { method: "HEAD", cache: "no-store" });
    return r.ok;
  } catch {
    return false;
  }
}

export let modelSource = null;

/** Load once. onProgress({status, file, progress, loaded, total}). */
export function loadGemma(onProgress = () => {}) {
  loaded ??= (async () => {
    lib = await import(/* @vite-ignore */ TRANSFORMERS_URL);
    if (await localModelAvailable()) {
      // Served by our own server (offline-capable, no 3.4 GB internet download).
      lib.env.localModelPath = "/models/"; // a path, not a full URL (a full URL breaks tokenizer loading)
      lib.env.allowLocalModels = true;
      lib.env.allowRemoteModels = false;
      lib.env.useBrowserCache = false; // the files are already on this device; avoid a second 3.4 GB copy
      modelSource = "local server";
    } else {
      modelSource = "huggingface.co";
    }
    const t0 = performance.now();
    const processor = await lib.AutoProcessor.from_pretrained(MODEL_ID);
    const model = await lib.Gemma4ForConditionalGeneration.from_pretrained(MODEL_ID, { dtype: "q4f16", device: "webgpu", progress_callback: onProgress });
    return { processor, model, loadSeconds: (performance.now() - t0) / 1000, source: modelSource };
  })();
  loaded.catch(() => (loaded = null)); // allow a retry after a failure
  return loaded;
}

async function generate(content, { audio = null, maxNewTokens = 400 } = {}) {
  const { processor, model } = await loadGemma();
  const messages = [{ role: "user", content }];
  const prompt = processor.apply_chat_template(messages, { enable_thinking: false, add_generation_prompt: true });
  const inputs = await processor(prompt, null, audio, { add_special_tokens: false });
  const outputs = await model.generate({ ...inputs, max_new_tokens: maxNewTokens, do_sample: false });
  const decoded = processor.batch_decode(outputs.slice(null, [inputs.input_ids.dims.at(-1), null]), { skip_special_tokens: true });
  return decoded[0].trim();
}

/** Decode a recorded Blob / ArrayBuffer to 16 kHz mono Float32Array (what Gemma expects). */
export async function toMono16k(data) {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data;
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const ch = audio.getChannelData(0);
    return ch.length > 16000 * 30 ? ch.slice(0, 16000 * 30) : ch; // Gemma: max 30 s
  } finally {
    ctx.close();
  }
}

const LANG = { "ta-IN": "Tamil", "en-IN": "English", "hi-IN": "Hindi" };

/** Speech -> text on the device. */
export async function transcribe(audio16k, lang = "ta-IN") {
  const L = LANG[lang] ?? "Tamil";
  const text =
    `Transcribe the following speech segment in ${L} into ${L} text.\n` +
    "Follow these specific instructions for formatting the answer:\n" +
    "* Only output the transcription, with no newlines.\n" +
    "* When transcribing numbers, write the digits, i.e. write 1.7 and not one point seven, and write 3 instead of three.";
  return generate([{ type: "audio" }, { type: "text", text }], { audio: audio16k, maxNewTokens: 200 });
}

const SYSTEM =
  "You fill one section of a newborn home-visit form from what an ASHA health worker said (Tamil, English or mixed, from speech-to-text, no punctuation). " +
  "Return ONLY a JSON object with exactly the given keys. Use null when something was not said or is unclear. Never guess. " +
  'yes_no fields: "yes", "no", or "unknown" (she said she does not know: தெரியாது / தெரியல). For "Feeding less / stopped", a baby feeding well means "no". ' +
  "Numbers as digits (ரெண்டு=2, மூணு=3, இரண்டரை=2.5, புள்ளி=decimal point). If the speaker corrects herself, use the last value.";

function fieldLine(f) {
  const type = f.type === "yes_no" ? '"yes"|"no"|"unknown"|null' : f.type === "integer" ? "integer|null" : f.type === "number" ? `number|null${f.unit ? ` (${f.unit})` : ""}` : "string|null";
  return `"${f.key}": ${type}  // ${f.label_en}`;
}

/** First {...} block in the model's answer, parsed; {} when there is none. */
export function parseJsonObject(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return {};
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return {};
  }
}

/** Transcript -> {values, snippets, needs_review, engine} (same shape as the server / rule parser). */
export async function extractSectionOnDevice(transcript, fields) {
  const usable = fields.filter((f) => !f.worker_only && !f.auto);
  const text = `${SYSTEM}\n\nKeys:\n{\n${usable.map(fieldLine).join(",\n")}\n}\n\nTranscript:\n<<<${transcript}>>>\n\nJSON:`;
  const raw = await generate([{ type: "text", text }], { maxNewTokens: 300 });
  const obj = parseJsonObject(raw);
  const values = Object.fromEntries(usable.map((f) => [f.key, null]));
  const needs_review = [];
  for (const f of usable) {
    let v = obj[f.key];
    if (v === undefined || v === null || v === "") continue;
    if (f.type === "integer" && typeof v === "number") v = Math.round(v);
    if ((f.type === "number" || f.type === "integer") && typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) v = Number(v);
    if (validateValue(f, v) !== null) continue; // out of range / wrong type: dropped
    values[f.key] = v;
    needs_review.push(f.key);
  }
  return { values, snippets: {}, needs_review, engine: "gemma-on-device", raw };
}
