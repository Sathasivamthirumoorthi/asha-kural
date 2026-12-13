// Sync: beneficiaries first, then visits (+ filled PDF), each with the phone's own UUID as the
// idempotency key, so a retry after a lost response never makes a duplicate on the server.
//
// Runs when the app opens, when the phone comes back online, after every save, and from the
// "Sync now" button. One run at a time. Failures leave records "pending" for the next run.
import * as store from "./store.js";
import { authHeaders } from "./auth.js";

let running = null;
const listeners = new Set();

/** Subscribe to sync state changes: fn({pending, running, lastError, lastSyncAt}). */
export function onSyncChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let lastError = null;
let lastSyncAt = null;

const isPending = (r) => r.sync_status !== "synced" && r.sync_status !== "rejected";

/** {pending, rejected}: records still to upload, and visits the server refused (not retried). */
export async function syncCounts() {
  const [bs, vs] = await Promise.all([store.getAll("beneficiaries"), store.getAll("visits")]);
  return { pending: bs.filter(isPending).length + vs.filter(isPending).length, rejected: vs.filter((v) => v.sync_status === "rejected").length };
}

async function notify(over = {}) {
  const counts = await syncCounts();
  for (const fn of listeners) fn({ ...counts, running: Boolean(running), lastError, lastSyncAt, ...over });
}

// A village network often hangs instead of failing. Without a timeout one stuck upload would keep
// the sync "running" forever and nothing would ever retry. A free server waking up takes ~1 min.
export const SYNC_TIMEOUT_MS = 75000;

async function post(url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SYNC_TIMEOUT_MS);
  let r;
  try {
    r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), ...authHeaders() }, signal: ctrl.signal });
  } catch (err) {
    throw new Error(err.name === "AbortError" ? `${url}: no answer in ${SYNC_TIMEOUT_MS / 1000} s` : `${url}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (r.status === 200 || r.status === 201) return r.json();
  const detail = await r.text().catch(() => "");
  const err = new Error(r.status === 401 ? "Login expired: log out and log in again with internet" : `${url} ${r.status} ${detail.slice(0, 160)}`);
  err.status = r.status;
  throw err;
}

/**
 * @param makePdf async (beneficiary) => Blob, used when a visit has no stored PDF (e.g. demo seed visits)
 * @returns {Promise<{beneficiaries: number, visits: number, failed: number}>}
 */
export function syncNow({ makePdf } = {}) {
  if (running) return running;
  running = (async () => {
    const result = { beneficiaries: 0, visits: 0, failed: 0 };
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await notify({ running: false }); // offline: nothing is sent now, but show what is waiting ("📤 1 waiting")
      running = null; // finished: without this every later sync returned this stale run and never sent
      return result;
    }
    lastError = null;
    await notify();
    try {
      // 1. Beneficiaries first: the server refuses a visit for an unknown mother (409).
      for (const b of await store.getAll("beneficiaries")) {
        if (!isPending(b)) continue;
        try {
          const { sync_status, ...body } = b;
          await post("/api/beneficiaries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          await store.put("beneficiaries", { ...b, sync_status: "synced" });
          result.beneficiaries++;
        } catch (err) {
          result.failed++;
          lastError = err.message;
          if (err.status === 401) return result;
        }
      }
      // 2. Visits, oldest first, each with its filled PDF.
      const visits = (await store.getAll("visits")).filter(isPending).sort((a, b) => a.confirmed_at.localeCompare(b.confirmed_at));
      for (const v of visits) {
        try {
          let pdf = (await store.get("pdfs", v.idempotency_key))?.blob ?? null;
          if (!pdf && makePdf) {
            const b = await store.get("beneficiaries", v.beneficiary_id);
            pdf = b ? await makePdf(b).catch(() => null) : null;
          }
          const { sync_status, synced_at, ...body } = v;
          const form = new FormData();
          form.append("visit", JSON.stringify(body));
          if (pdf) form.append("pdf", pdf, `${v.idempotency_key}.pdf`);
          const res = await post("/api/visits", { method: "POST", body: form });
          await store.put("visits", { ...v, sync_status: "synced", synced_at: res.visit?.synced_at ?? new Date().toISOString() });
          result.visits++;
        } catch (err) {
          result.failed++;
          lastError = err.message;
          if (err.status === 401) return result;
          // 422 = the server refused the data: retrying will not help; keep it visible as an error.
          if (err.status === 422) await store.put("visits", { ...v, sync_status: "rejected", sync_error: err.message.slice(0, 300) });
        }
      }
      if (!result.failed) lastSyncAt = new Date().toISOString();
      await refreshPartnerStatus().catch(() => {});
      return result;
    } finally {
      running = null;
      await notify();
    }
  })();
  return running;
}

// ---------------------------------------------------------------- Visit Feed answers
// Other systems (e.g. the PHC Register) read her synced visits from the Visit Feed and answer
// accepted / rejected + reason. Saved on each visit as `partner_status` so the saved-visit line can
// show it, also offline later. Never blocks anything: failures are ignored.

/** GET /api/visits/status and store any changed answer. Returns how many visits changed. */
export async function refreshPartnerStatus() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0;
  const r = await fetch("/api/visits/status", { headers: authHeaders() });
  if (!r.ok) return 0;
  const answers = await r.json();
  let changed = 0;
  for (const a of answers) {
    const v = await store.get("visits", a.visit_id);
    if (!v) continue;
    const before = v.partner_status ?? {};
    const prev = before[a.consumer];
    if (prev && prev.status === a.status && prev.reason === a.reason) continue;
    await store.put("visits", { ...v, partner_status: { ...before, [a.consumer]: { status: a.status, reason: a.reason, at: a.at } } });
    changed++;
  }
  if (changed) await notify();
  return changed;
}
