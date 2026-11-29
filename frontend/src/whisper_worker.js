// Backup speech-to-text in its own worker, on the CPU (WASM).
//
// Why a worker: when a phone's GPU stops mid-run (WebGPU "Device is lost"), ONNX Runtime in that
// page is broken for every model, CPU ones included, until the page reloads. A worker has its own
// fresh runtime, so the light model still works without losing the visit the ASHA is filling.
// Same model files and browser cache as the page (Cache API "transformers-cache"), so it works offline.

let asr = null;
let loadedId = null;

self.onmessage = async (e) => {
  const { id, libUrl, ortPath, modelId, dtype, audio, language } = e.data;
  try {
    if (!asr || loadedId !== modelId) {
      const L = await import(libUrl);
      L.env.backends.onnx.wasm.wasmPaths = ortPath;
      L.env.localModelPath = "/models/";
      L.env.allowLocalModels = true;
      L.env.allowRemoteModels = true;
      L.env.useBrowserCache = true;
      asr = await L.pipeline("automatic-speech-recognition", modelId, { device: "wasm", dtype });
      loadedId = modelId;
    }
    const t0 = performance.now();
    const out = await asr(audio, { language, task: "transcribe", chunk_length_s: 30 });
    self.postMessage({ id, text: (out?.text ?? "").trim(), seconds: (performance.now() - t0) / 1000 });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
