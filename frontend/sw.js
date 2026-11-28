// Service worker: cache the app shell, template, blank PDF and font so the app works offline.
// Bump VERSION on every deploy (Phase 6: service worker versioning).
const VERSION = "v0.1.0";
const CACHE = `asha-saathi-${VERSION}`;
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "assets/icon.svg",
  "assets/hbnc_home_visit.v1.json",
  "assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf",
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
  // Cache first for the shell, fall back to network.
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
