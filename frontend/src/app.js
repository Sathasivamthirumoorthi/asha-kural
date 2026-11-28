// Screens and navigation. Phase 0: health check, online badge, ta-IN speech test.
import { createRecognizer, speechSupported } from "./voice.js";

const $ = (id) => document.getElementById(id);

function showNet() {
  $("net").textContent = navigator.onLine ? "Online" : "Offline";
}
addEventListener("online", showNet);
addEventListener("offline", showNet);
showNet();

async function checkHealth() {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    $("health").textContent = JSON.stringify(await r.json(), null, 2);
  } catch (err) {
    $("health").textContent = "Server not reachable (offline?)";
  }
}
checkHealth();

function speechTest(lang) {
  if (!speechSupported()) {
    $("speech-status").textContent = "Web Speech API not available in this browser. Use Chrome on Android.";
    $("speech-status").className = "err";
    return;
  }
  const t0 = performance.now();
  const rec = createRecognizer({
    lang,
    onText: (text, isFinal) => {
      $("transcript").textContent = text;
      if (isFinal) $("speech-status").textContent = `${lang} · final after ${Math.round(performance.now() - t0)} ms`;
    },
    onError: (e) => {
      $("speech-status").textContent = `Error: ${e}`;
      $("speech-status").className = "err";
    },
  });
  $("speech-status").className = "muted";
  $("speech-status").textContent = `Listening (${lang})…`;
  rec.start();
}
$("speak").addEventListener("click", () => speechTest("ta-IN"));
$("speak-hi").addEventListener("click", () => speechTest("hi-IN"));

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW registration failed", e));
}
