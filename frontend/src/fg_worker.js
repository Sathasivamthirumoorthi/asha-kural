// FunctionGemma (ANC gap-filler) on the CPU, in a worker, so the page stays responsive while it runs.
// Same library, ONNX Runtime and browser cache as offline Whisper (see whisper_worker.js).

let L = null;
let loaded = null;

async function lib(libUrl, ortPath) {
  if (L) return L;
  L = await import(libUrl);
  L.env.backends.onnx.wasm.wasmPaths = ortPath;
  if (self.crossOriginIsolated) L.env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  L.env.localModelPath = "/models/";
  L.env.allowLocalModels = true;
  L.env.allowRemoteModels = true; // our server's copy first, else Hugging Face (Sathasivam16/functiongemma-anc-ta-ONNX)
  L.env.useBrowserCache = true;
  return L;
}

function load(msg) {
  const { id, libUrl, ortPath, modelId, dtype, chunks } = msg;
  loaded ??= (async () => {
    const T = await lib(libUrl, ortPath);
    const progress_callback = (p) => self.postMessage({ id, progress: { status: p.status, file: p.file, progress: p.progress, loaded: p.loaded, total: p.total } });
    const tok = await T.AutoTokenizer.from_pretrained(modelId, { progress_callback });
    const model = await T.AutoModelForCausalLM.from_pretrained(modelId, { dtype, device: "wasm", use_external_data_format: chunks, progress_callback });
    return { tok, model };
  })();
  loaded.catch(() => (loaded = null)); // allow a retry
  return loaded;
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    const { tok, model } = await load(msg);
    if (msg.type === "load") return self.postMessage({ id: msg.id, done: true });
    const t0 = performance.now();
    const prompt = tok.apply_chat_template(msg.messages, { tools: msg.tools, tokenize: false, add_generation_prompt: true });
    const inputs = tok(prompt, { add_special_tokens: false }); // the chat template already starts with <bos>
    const out = await model.generate({ ...inputs, max_new_tokens: 160, do_sample: false });
    const text = tok.decode(out.slice(null, [inputs.input_ids.dims[1], null])[0], { skip_special_tokens: false });
    self.postMessage({ id: msg.id, done: true, text, seconds: (performance.now() - t0) / 1000 });
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err?.message ?? err) });
  }
};
