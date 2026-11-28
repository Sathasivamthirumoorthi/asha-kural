// Service worker: cache the app shell, template, blank PDF and font so the app works offline.
// Bump VERSION on every deploy (Phase 6: service worker versioning).
const VERSION = "v0.7.0";
const CACHE = `asha-saathi-${VERSION}`;
const SHELL = [
  "./",
  "index.html",
  "styles.css",
  "manifest.webmanifest",
  "assets/icon.svg",
  "assets/hbnc_home_visit.v1.json",
  "assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf",
  "assets/demo_beneficiaries.json",
  "vendor/pdf-lib.min.js",
  "src/app.js",
  "src/schedule.js",
  "src/form_renderer.js",
  "src/voice.js",
  "src/extract_client.js",
  "src/rules_parser.js",
  "src/validation.js",
  "src/danger_rules.js",
  "src/pdf_fill.js",
  "src/store.js",
  "src/sync.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return; // network only
  // Network first (so a redeploy shows at once), cache as the offline fallback.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});
