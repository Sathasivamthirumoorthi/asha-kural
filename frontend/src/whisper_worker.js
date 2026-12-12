// Speech-to-text on the CPU (WASM), in a worker.
//
// - The page stays responsive while Whisper runs (a phone CPU needs seconds per clip).
// - When a phone's GPU stops mid-run (WebGPU "Device is lost"), ONNX Runtime in the page is broken
//   for every model until reload; this worker has its own fresh runtime.
// - With cross-origin isolation (server headers COOP/COEP) it uses several CPU cores.
// Same model files and browser cache as the page (Cache API "transformers-cache"), so it works offline.

let L = null;
const pipes = {};

async function lib(libUrl, ortPath) {
  if (L) return L;
  L = await import(libUrl);
  L.env.backends.onnx.wasm.wasmPaths = ortPath;
  // 4 threads measured fastest (7 was slower: 33 s vs 24 s for a 14 s clip, whisper-small, laptop).
  if (self.crossOriginIsolated) L.env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  L.env.localModelPath = "/models/";
  L.env.allowLocalModels = true;
  L.env.allowRemoteModels = true;
  L.env.useBrowserCache = true;
  return L;
}

function load(msg) {
  const { id, libUrl, ortPath, modelId, dtype } = msg;
  const key = `${modelId}:${JSON.stringify(dtype)}`; // same repo, 8-bit and 4-bit files
  // One voice model in memory at a time: two (e.g. Tamil + English) crash a phone tab.
  for (const k of Object.keys(pipes)) {
    if (k === key) continue;
    const old = pipes[k];
    delete pipes[k];
    old.then((p) => p.dispose?.()).catch(() => {});
  }
  pipes[key] ??= (async () => {
    const T = await lib(libUrl, ortPath);
    return T.pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype,
      progress_callback: (p) => self.postMessage({ id, progress: { status: p.status, file: p.file, progress: p.progress, loaded: p.loaded, total: p.total } }),
    });
  })();
  pipes[key].catch(() => delete pipes[key]); // allow a retry
  return pipes[key];
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    const asr = await load(msg);
    if (msg.type === "load") {
      self.postMessage({ id: msg.id, done: true, threads: L.env.backends.onnx.wasm.numThreads ?? 1 });
      return;
    }
    const t0 = performance.now();
    const out = await asr(msg.audio, { language: msg.language, task: msg.task ?? "transcribe", chunk_length_s: 30 });
    self.postMessage({ id: msg.id, done: true, text: (out?.text ?? "").trim(), seconds: (performance.now() - t0) / 1000 });
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err?.message ?? err) });
  }
};
