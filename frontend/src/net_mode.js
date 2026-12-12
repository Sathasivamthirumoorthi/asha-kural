// Where the AI runs: one switch for voice (speech-to-text) and form filling.
//   auto    (default) the server (Groq) when the phone has internet, the phone's own models when not.
//           If the server just failed (timeout, no real internet behind the Wi-Fi, rate limit), the
//           phone's models are used for a short while so she does not wait for every section.
//   online  always the server when there is any network (the phone only if the server fails).
//   offline always the phone's own models, even with internet (sending visits still uses internet).
// Sync and login never look at this switch: they follow the real network.

export const NET_MODES = ["auto", "online", "offline"];
const KEY = "asha-kural-net-mode";
export const REST_MS = 120000; // Auto: after a server failure, stay on the phone this long

let lastFail = 0;
const listeners = new Set();

export function netMode() {
  try {
    const m = localStorage.getItem(KEY);
    return NET_MODES.includes(m) ? m : "auto";
  } catch {
    return "auto";
  }
}

export function setNetMode(mode) {
  if (!NET_MODES.includes(mode)) return;
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* private mode: the choice lasts until the page closes */
  }
  lastFail = 0;
  notify();
}

/** The browser says there is a network (true when unknown, e.g. in tests). */
export const hasNetwork = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** The server may be used at all (switch not on Offline, and there is a network). */
export const cloudAllowed = () => netMode() !== "offline" && hasNetwork();

/** Auto mode is resting on the phone after a recent server failure. */
export const cloudResting = () => netMode() === "auto" && lastFail > 0 && Date.now() - lastFail < REST_MS;

/** First choice is the server (else the phone's own models). */
export const useCloud = () => cloudAllowed() && !cloudResting();

/** Errors that mean the server could not be reached or could not answer (not a bad request). */
export const isCloudDown = (err) =>
  err?.name === "AbortError" || err?.name === "TypeError" || /server (429|5\d\d)/.test(err?.message ?? "");

/** Call after a server call failed: Auto rests on the phone for REST_MS. */
export function cloudFailed(err) {
  if (err && !isCloudDown(err)) return;
  lastFail = Date.now();
  notify();
}

/** The network came back or a call worked: try the server again at once. */
export function cloudRecovered() {
  if (!lastFail) return;
  lastFail = 0;
  notify();
}

export function onNetModeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a broken listener must not stop the others */
    }
  }
}
