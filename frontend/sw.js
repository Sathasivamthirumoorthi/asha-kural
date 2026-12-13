// Service worker: cache the app shell, template, blank PDF and font so the app works offline.
// Bump VERSION on every deploy (Phase 6: service worker versioning).
const VERSION = "v1.15.2";
const CACHE = `asha-saathi-${VERSION}`;
const NETWORK_TIMEOUT_MS = 3000;
// The offline voice / offline AI engine (ONNX Runtime .wasm, 27 MB): its own cache, kept across app
// updates. In the app cache it was deleted by every update and only came back when the phone's own
// voice ran online, which no longer happens (online uses the server): offline voice then broke.
// Bump the number only when the files in vendor/ort change.
const ENGINE_CACHE = "asha-engine-1";
const SHELL = [
  "./",
  "index.html",
  "styles.css",
  "manifest.webmanifest",
  "assets/icon.svg",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/asha-visit.webp",
  "assets/forms.json",
  "assets/hbnc_home_visit.v1.json",
  "assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf",
  "assets/demo_beneficiaries.json",
  "vendor/pdf-lib.min.js",
  "src/app.js",
  "src/schedule.js",
  "src/beneficiary.js",
  "src/card_voice.js",
  "src/form_renderer.js",
  "src/voice.js",
  "src/extract_client.js",
  "src/net_mode.js",
  "src/rules_parser.js",
  "src/whole_visit.js",
  "src/crumbs.js",
  "src/validation.js",
  "src/breath.js",
  "src/danger_rules.js",
  "src/pdf_fill.js",
  "src/store.js",
  "src/i18n.js",
  "src/sync.js",
  "src/auth.js",
  "src/anc.js",
  "src/record_pdf.js",
  "src/proof.js",
  "src/team_board.js",
  "src/step_mode.js",
  "assets/audio/index.json",
  "assets/anc_home_visit.v1.json",
  "src/whisper.js",
  "src/whisper_worker.js",
  "src/fg_extract.js",
  "src/fg_worker.js",
  "assets/fg_anc_tools.json",
  // Offline voice runtime (small files). The model itself and the 27 MB ONNX Runtime .wasm are
  // stored when the worker downloads "Offline voice" (see whisper.js warmOfflineFiles).
  "vendor/transformers/transformers.min.js",
  "vendor/ort/ort-wasm-simd-threaded.asyncify.mjs",
];
// Every module app.js imports must be listed above: frontend/tests/sw_shell.test.mjs checks this.

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // Delete only OLD COPIES OF THIS APP's files. Never touch other caches: "transformers-cache" holds
  // the downloaded offline-voice model (hundreds of MB); deleting it would silently break offline voice
  // after every update (this happened once, see sw_shell.test.mjs).
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("asha-saathi-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return; // network only
  // AI model files: Transformers.js keeps its own copy (Cache API); do not store them twice.
  if (url.pathname.startsWith("/models/") || url.hostname.endsWith("huggingface.co") || url.hostname.endsWith("hf.co")) return;
  // Voice engine: cache first from its own cache (fixed file names, kept across updates).
  if (url.origin === location.origin && url.pathname.startsWith("/vendor/ort/")) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(ENGINE_CACHE);
        const hit = await cache.match(e.request, { ignoreSearch: true });
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) await cache.put(e.request, res.clone());
        return res;
      })()
    );
    return;
  }
  // Network first (so a redeploy shows at once), cache as the offline fallback.
  // A village network often "hangs" instead of failing: if the network has not answered within
  // NETWORK_TIMEOUT_MS and we have a cached copy, serve the copy (the network reply still updates the cache).
  e.respondWith(
    (async () => {
      const cached = await caches.match(e.request, { ignoreSearch: true });
      const network = fetch(e.request).then((res) => {
        if (res.ok && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      });
      // Only a page (navigation) falls back to the app's start page; never hand HTML to a script or .wasm.
      const fallback = () => cached || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error());
      if (!cached) return network.catch(fallback);
      const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS));
      return Promise.race([network.catch(fallback), timeout]);
    })()
  );
});
