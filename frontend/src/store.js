// IndexedDB storage on the phone. Everything works offline; sync.js (Phase 5) uploads later.
//
// Stores:
//   beneficiaries  key: id                 Annexure 1a card (mother + baby)
//   visits         key: idempotency_key    confirmed visits (locked); index by beneficiary_id
//   drafts         key: "<beneficiary_id>:<day>"  unsaved form values, saved on every change
//   pdfs           key: idempotency_key    filled PDF blobs (Phase 4)
//   meta           key: key                misc (demo seed date, worker name)
import { ANC_TEMPLATE_ID, ANC_WINDOWS, addDays, eddFrom, isoDate } from "./schedule.js";

export const DB_NAME = "asha-saathi";
export const DB_VERSION = 1;

let dbPromise;
let dbName = DB_NAME;

/** Each logged-in person has her own database on the phone: two ASHAs on one phone never mix. */
export function useUser(userId) {
  const next = userId ? `${DB_NAME}-${userId}` : DB_NAME;
  if (next === dbName) return;
  dbPromise?.then((db) => db.close()).catch(() => {});
  dbPromise = undefined;
  dbName = next;
}

export function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("beneficiaries", { keyPath: "id" });
      const visits = db.createObjectStore("visits", { keyPath: "idempotency_key" });
      visits.createIndex("beneficiary_id", "beneficiary_id");
      db.createObjectStore("drafts", { keyPath: "key" });
      db.createObjectStore("pdfs", { keyPath: "idempotency_key" });
      db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode = "readonly") {
  return (await openDb()).transaction(store, mode).objectStore(store);
}

export const get = async (store, key) => done((await tx(store)).get(key));
export const getAll = async (store) => done((await tx(store)).getAll());
export const put = async (store, value) => done((await tx(store, "readwrite")).put(value));
export const del = async (store, key) => done((await tx(store, "readwrite")).delete(key));

export async function visitsFor(beneficiaryId) {
  const store = await tx("visits");
  const list = await done(store.index("beneficiary_id").getAll(beneficiaryId));
  return list.sort((a, b) => a.visit_day - b.visit_day || a.confirmed_at.localeCompare(b.confirmed_at));
}

/** Latest confirmed visit per day (a correction is a new visit; the latest wins). */
export function latestPerDay(visits) {
  const byDay = new Map();
  for (const v of visits) {
    const prev = byDay.get(v.visit_day);
    if (!prev || v.confirmed_at > prev.confirmed_at) byDay.set(v.visit_day, v);
  }
  return byDay;
}

export const draftKey = (beneficiaryId, day) => `${beneficiaryId}:${day}`;

/** extra: { snippets, capture } from voice input. */
export async function saveDraft(beneficiaryId, day, values, fieldStatus, extra = {}) {
  return put("drafts", { key: draftKey(beneficiaryId, day), beneficiary_id: beneficiaryId, visit_day: day, values, field_status: fieldStatus, ...extra, updated_at: new Date().toISOString() });
}

export const loadDraft = (beneficiaryId, day) => get("drafts", draftKey(beneficiaryId, day));
export const clearDraft = (beneficiaryId, day) => del("drafts", draftKey(beneficiaryId, day));

async function clearAll() {
  const db = await openDb();
  const names = ["beneficiaries", "visits", "drafts", "pdfs", "meta"];
  const t = db.transaction(names, "readwrite");
  names.forEach((n) => t.objectStore(n).clear());
  return new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

// Synthetic demo mothers all have ids with this prefix (assets/demo_beneficiaries.json).
export const DEMO_ID_PREFIX = "b0000000-0000-4000-8000-";

/**
 * Pure check behind onlyDemoData: nothing the worker made. No visit she saved, no form half-filled,
 * no mother she added (New birth) and no demo card she edited (updated_at).
 */
export function demoOnly({ beneficiaries = [], visits = [], drafts = [] }) {
  return (
    drafts.length === 0 &&
    visits.every((v) => v.capture?.source === "demo_seed") &&
    beneficiaries.every((b) => b.id?.startsWith(DEMO_ID_PREFIX) && !b.updated_at)
  );
}

/**
 * True when the demo data is from an earlier day (or an older demo set) and the phone holds only demo data.
 * Then it is safe to load the demo again for today (this wipes the phone).
 */
// Bump when the demo data gains something new (2: pregnant women for the ANC form; 4: vaccines and
// birth plans in the demo history, so carry-forward shows).
export const SEED_VERSION = 4;

export async function onlyDemoData() {
  const seeded = (await get("meta", "seeded_on"))?.value;
  const version = (await get("meta", "seed_version"))?.value ?? 1;
  if (!seeded || (seeded === isoDate() && version === SEED_VERSION)) return false;
  const [beneficiaries, visits, drafts] = await Promise.all([getAll("beneficiaries"), getAll("visits"), getAll("drafts")]);
  return demoOnly({ beneficiaries, visits, drafts });
}

/**
 * Load the synthetic demo data. Dates are relative to today so the due list always has work.
 * Runs once on first open; `force` wipes everything and seeds again ("Reset demo data").
 */
/**
 * Demo ids for one ASHA: the same six synthetic mothers, but each ASHA's copies have their own ids,
 * so two ASHAs' demo mothers never clash on the server. tag: 3 digits from the user id.
 */
export function demoTag(userId) {
  if (!userId) return "000";
  let n = 0;
  for (const ch of String(userId)) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return String(n + 1).padStart(3, "0");
}

// Synthetic place for demo history (proof of visit): a fixed point near each made-up mother's home.
function demoProof(id, visitDate) {
  const n = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7);
  return { at: `${visitDate}T10:00:00.000Z`, place: "gps", lat: Math.round((11.0168 + (n % 97) / 10000) * 1e5) / 1e5, lon: Math.round((76.9558 + (n % 89) / 10000) * 1e5) / 1e5, accuracy_m: 15 };
}

export async function seedDemo({ force = false, template, ashaName, userId } = {}) {
  const tag = demoTag(userId);
  if (!force && (await get("meta", "seeded_on"))) return false;
  if (force) await clearAll();
  const today = isoDate();
  const data = await (await fetch("assets/demo_beneficiaries.json")).json();
  for (const src of data.beneficiaries) {
    const { delivery_days_ago, discharge_mother_days_ago, discharge_baby_days_ago, past_visits = [], _demo, ...rest } = src;
    const b = {
      ...rest,
      id: tag === "000" ? rest.id : `${DEMO_ID_PREFIX}${tag}${rest.id.slice(-9)}`,
      ...(ashaName ? { asha_name: ashaName } : {}), // the demo mothers are the logged-in ASHA's
      delivery_date: addDays(today, -delivery_days_ago),
      discharge_date_mother: discharge_mother_days_ago == null ? null : addDays(today, -discharge_mother_days_ago),
      discharge_date_baby: discharge_baby_days_ago == null ? null : addDays(today, -discharge_baby_days_ago),
      created_at: new Date().toISOString(),
      sync_status: "local",
    };
    await put("beneficiaries", b);
    for (const pv of past_visits) {
      const visitDate = addDays(b.delivery_date, pv.visit_day - 1);
      await put("visits", {
        // Stable, unique per mother + day, UUID-shaped.
        idempotency_key: `d0000000-0000-4000-8${b.id.slice(-3)}-${tag}${String(pv.visit_day).padStart(9, "0")}`,
        beneficiary_id: b.id,
        template_id: "hbnc_home_visit", // the births are always HBNC, whichever form is open
        template_version: 1,
        visit_day: pv.visit_day,
        visit_date: visitDate,
        values: { visit_date: visitDate, ...pv.values },
        field_status: {},
        danger_matches: [],
        danger_not_checked: [],
        counselling_given: [],
        confirmed_at: `${visitDate}T10:00:00.000Z`,
        worker_name: b.asha_name,
        capture: { source: "demo_seed" },
        proof: demoProof(b.id, visitDate),
        // Demo history is uploaded like any visit, so the supervisor's dashboard knows which
        // visits are already done (otherwise every past visit would show as overdue there).
        sync_status: "local",
      });
    }
  }
  // Pregnant women for the ANC form (dates relative to today, like the births above).
  for (const src of data.pregnancies ?? []) {
    const { lmp_days_ago, past_visits = [], _demo, ...rest } = src;
    const lmp = addDays(today, -lmp_days_ago);
    const b = {
      ...rest,
      program: ANC_TEMPLATE_ID,
      ...(ashaName ? { asha_name: ashaName } : {}),
      id: tag === "000" ? rest.id : `${DEMO_ID_PREFIX}${tag}${rest.id.slice(-9)}`,
      lmp_date: lmp,
      edd: eddFrom(lmp),
      created_at: new Date().toISOString(),
      sync_status: "local",
    };
    await put("beneficiaries", b);
    for (const pv of past_visits) {
      const w = ANC_WINDOWS.find((x) => x.n === pv.visit_day);
      const visitDate = addDays(lmp, Math.max(6, w.from_week) * 7 + 5);
      await put("visits", {
        idempotency_key: `d0000000-0000-4000-8${b.id.slice(-3)}-${tag}${String(pv.visit_day).padStart(9, "0")}`,
        beneficiary_id: b.id,
        template_id: ANC_TEMPLATE_ID,
        template_version: 1,
        visit_day: pv.visit_day,
        visit_date: visitDate,
        values: { visit_date: visitDate, ...pv.values },
        field_status: {},
        danger_matches: [],
        danger_not_checked: [],
        counselling_given: [],
        confirmed_at: `${visitDate}T10:00:00.000Z`,
        worker_name: b.asha_name,
        capture: { source: "demo_seed" },
        proof: demoProof(b.id, visitDate),
        sync_status: "local",
      });
    }
  }
  await put("meta", { key: "seeded_on", value: today });
  await put("meta", { key: "seed_version", value: SEED_VERSION });
  return true;
}
