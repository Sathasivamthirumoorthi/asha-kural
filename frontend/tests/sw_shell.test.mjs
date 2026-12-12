// Run: node --test "frontend/tests/*.test.mjs"
// Offline guard: every module the app loads must be in the service worker's SHELL list, otherwise
// the whole app fails to start without internet (this happened once, when the voice modules were added).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

function shellList() {
  const src = read("../sw.js");
  const body = src.slice(src.indexOf("const SHELL = ["), src.indexOf("];", src.indexOf("const SHELL = [")));
  return new Set([...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
}

/** All modules reachable from src/app.js through static `import ... from "./x.js"`. */
function staticImports(entry = "app.js", seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const m of read(`../src/${entry}`).matchAll(/^import[^;]*?from\s+"\.\/([\w.-]+\.js)";/gm)) staticImports(m[1], seen);
  return seen;
}

test("every statically imported module is cached for offline use", () => {
  const shell = shellList();
  for (const mod of staticImports()) assert.ok(shell.has(`src/${mod}`), `src/${mod} missing from SHELL in sw.js`);
});

test("offline voice runtime and page assets are in the shell", () => {
  const shell = shellList();
  for (const f of ["index.html", "styles.css", "assets/forms.json", "assets/hbnc_home_visit.v1.json", "vendor/pdf-lib.min.js", "vendor/transformers/transformers.min.js", "vendor/ort/ort-wasm-simd-threaded.asyncify.mjs", "src/whisper_worker.js"]) {
    assert.ok(shell.has(f), `${f} missing from SHELL`);
  }
});

test("an app update never deletes the downloaded voice model", () => {
  // The activate handler may only delete old copies of the app's own cache ("asha-saathi-<version>"),
  // never "transformers-cache" (the Whisper model). A blanket `k !== CACHE` delete wiped it once.
  const src = read("../sw.js");
  const activate = src.slice(src.indexOf('addEventListener("activate"'), src.indexOf('addEventListener("fetch"'));
  assert.match(activate, /startsWith\("asha-saathi-"\)/, "activate must only delete asha-saathi-* caches");
  assert.ok(src.includes("const CACHE = `asha-saathi-${VERSION}`"), "app cache name must start with asha-saathi-");
});

test("the voice engine (.wasm) is kept in its own cache that app updates never delete", () => {
  const src = read("../sw.js");
  assert.match(src, /const ENGINE_CACHE = "asha-engine-\d+"/);
  assert.ok(src.includes('url.pathname.startsWith("/vendor/ort/")'), "ORT files must be served from ENGINE_CACHE");
  assert.ok(!"asha-engine-1".startsWith("asha-saathi-"), "engine cache must not match the activate delete filter");
  assert.match(src, /mode === "navigate" \? caches.match\("index.html"\)/, "only page navigations may fall back to index.html");
});
