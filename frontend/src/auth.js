// Login on the phone: mobile number + 4-digit PIN.
//
// The first login on a phone needs internet: the server checks the PIN and gives a signed token
// (valid 30 days). The phone then keeps a salted hash of the PIN, so the same person can log in
// again with no signal. Each person's records live in their own IndexedDB on the phone (store.js),
// so two ASHAs sharing a phone never see each other's mothers.
//
// localStorage:
//   asha-kural-session   {user, token}                       who is logged in now
//   asha-kural-accounts  {[phone]: {user, token, salt, hash}} people who logged in on this phone

const SESSION_KEY = "asha-kural-session";
const ACCOUNTS_KEY = "asha-kural-accounts";

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: login lasts for this page only */
  }
};

let memorySession = null;

/** {user: {id, name, role, anm_id, area, phone}, token} or null. */
export function session() {
  return memorySession ?? read(SESSION_KEY, null);
}

export const currentUser = () => session()?.user ?? null;

/** Headers for API calls that need the login. */
export function authHeaders() {
  const t = session()?.token;
  return t ? { Authorization: `Bearer ${t}` } : {};
}

/** Days left on the token (the server refuses an old one; a new online login refreshes it). */
export function tokenDaysLeft(token = session()?.token) {
  try {
    const payload = JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
    return Math.floor((payload.exp * 1000 - Date.now()) / 86400000);
  } catch {
    return -1;
  }
}

export const cleanPhone = (phone) => String(phone ?? "").replace(/\D/g, "").slice(-10);

async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const canHash = () => Boolean(globalThis.crypto?.subtle);

/** People who have logged in on this phone before (for quick, offline login). */
export function knownAccounts() {
  return Object.values(read(ACCOUNTS_KEY, {})).map((a) => a.user);
}

function startSession(user, token) {
  memorySession = { user, token };
  write(SESSION_KEY, memorySession);
}

/**
 * Log in. Online: the server decides. No internet (or no answer): a person who logged in on this
 * phone before is checked against the saved PIN hash.
 * @returns {Promise<{user, offline: boolean}>}  throws Error with a message to show
 */
export async function login(phone, pin, { fetchFn = fetch, online = navigator.onLine } = {}) {
  phone = cleanPhone(phone);
  pin = String(pin ?? "").trim();
  if (phone.length !== 10) throw new Error("Enter the 10-digit mobile number");
  if (!/^\d{4}$/.test(pin)) throw new Error("Enter the 4-digit PIN");
  let r = null;
  if (online) {
    try {
      r = await fetchFn("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone, pin }) });
    } catch {
      r = null; // no answer: try the offline login below
    }
  }
  if (r && (r.status === 401 || r.status === 429)) {
    const detail = (await r.json().catch(() => ({}))).detail;
    throw new Error(r.status === 429 ? "Too many wrong PINs. Wait a minute." : detail || "Wrong mobile number or PIN");
  }
  if (r?.ok) {
    const { token, user } = await r.json();
    const accounts = read(ACCOUNTS_KEY, {});
    if (canHash()) {
      const salt = crypto.randomUUID?.() ?? String(Math.random());
      accounts[phone] = { user, token, salt, hash: await pinHash(pin, salt) };
      write(ACCOUNTS_KEY, accounts);
    }
    startSession(user, token);
    return { user, offline: false };
  }
  const saved = read(ACCOUNTS_KEY, {})[phone];
  if (!saved) throw new Error(online ? "Could not reach the server. Try again." : "First login on this phone needs internet.");
  if (!canHash() || (await pinHash(pin, saved.salt)) !== saved.hash) throw new Error("Wrong mobile number or PIN");
  startSession(saved.user, saved.token);
  return { user: saved.user, offline: true };
}

/** Log out: the phone keeps this person's records and saved login for next time. */
export function logout() {
  memorySession = null;
  write(SESSION_KEY, null);
}

/** Remove a person from this phone's quick-login list (their records stay in their own store). */
export function forgetAccount(phone) {
  const accounts = read(ACCOUNTS_KEY, {});
  delete accounts[cleanPhone(phone)];
  write(ACCOUNTS_KEY, accounts);
}
