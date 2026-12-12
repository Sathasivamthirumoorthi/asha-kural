// Breadcrumb log: the last steps the app took, kept on the phone (localStorage), so a crash
// (Chrome "Aw, Snap!" ends the page) still leaves the last step before it. Shown on the Offline
// voice screen ("Problem log"). Holds step names, times and memory only: never her words.
const KEY = "asha-kural-crumbs";
const MAX = 60;

const memMB = () => {
  const m = globalThis.performance?.memory; // Chrome only
  return m ? Math.round(m.usedJSHeapSize / 1e6) : null;
};

export function readCrumbs() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

/** Save one step at once (synchronously: the page may die right after). */
export function crumb(step, detail = "") {
  try {
    const list = readCrumbs();
    list.push({ t: new Date().toISOString(), step, detail: String(detail).slice(0, 160), mem: memMB(), online: navigator.onLine });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* storage full or private mode: never break the app for a log */
  }
}

export function clearCrumbs() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Log errors too, and mark each app start (a start right after a step with no "done" = it died there). */
export function startCrumbs(version) {
  crumb("app start", `v${version} · ${navigator.deviceMemory ?? "?"} GB · ${navigator.userAgent.match(/Android [\d.]+|iPhone OS [\d_]+|Windows NT [\d.]+/)?.[0] ?? ""}`);
  addEventListener("error", (e) => crumb("error", `${e.message} @ ${String(e.filename).split("/").pop()}:${e.lineno}`));
  addEventListener("unhandledrejection", (e) => crumb("error (promise)", e.reason?.message ?? e.reason));
  document.addEventListener("visibilitychange", () => crumb(document.hidden ? "app hidden" : "app shown"));
}
