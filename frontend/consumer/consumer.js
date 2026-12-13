// PHC Register (demo consumer). Polls the public Visit Feed every 3 s with its own key, fills its own
// table, checks each visit by its own rules and sends the answer back (POST /api/feed/acks).
// Uses only the feed API: no code from the ASHA app, like an outside system.
import { COLUMNS, apply, hmisCounts } from "./rules.js";

const POLL_MS = 3000;
const LS = { key: "phc-register-key", cursor: "phc-register-cursor", rows: "phc-register-rows" };
const main = document.getElementById("main");
const dot = document.getElementById("dot");
const state = document.getElementById("state");

let register = JSON.parse(localStorage.getItem(LS.rows) || "{}");
let cursor = localStorage.getItem(LS.cursor) || "";
let lastCounts = null;
const fresh = new Set();

const key = () => localStorage.getItem(LS.key) || "";
const month = () => new Date().toISOString().slice(0, 7);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function save() {
  localStorage.setItem(LS.rows, JSON.stringify(register));
  localStorage.setItem(LS.cursor, cursor);
}

function setState(text, kind) {
  state.textContent = text;
  dot.className = `dot ${kind ?? ""}`;
}

function askKey(message = "") {
  setState("Needs its key", "err");
  main.innerHTML = `<form class="key"><b>Connect this register to the Visit Feed</b>
    <div class="muted">Enter this system's consumer key (DEMO_CONSUMER_KEY on the server).</div>
    <input type="password" name="k" autocomplete="off" required>
    <div class="muted" style="color:#a3332b">${esc(message)}</div>
    <button type="submit">Connect</button></form>`;
  main.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    localStorage.setItem(LS.key, e.target.k.value.trim());
    render();
    poll();
  };
}

async function sendAnswer(entry) {
  const r = await fetch("/api/feed/acks", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Consumer-Key": key() },
    body: JSON.stringify({ visit_id: entry.id, status: entry.status, reason: entry.reason }),
  });
  entry.answered = r.ok || r.status === 404; // 404: the visit is gone (demo reset): stop retrying
}

let timer = null;
async function poll() {
  clearTimeout(timer);
  if (!key()) return askKey();
  let feedOff = false;
  try {
    let more = true;
    while (more) {
      const r = await fetch(`/api/feed/visits?limit=50${cursor ? `&since=${encodeURIComponent(cursor)}` : ""}`, { headers: { "X-Consumer-Key": key() } });
      if (r.status === 401 || r.status === 403) {
        localStorage.removeItem(LS.key);
        return askKey("That key was not accepted.");
      }
      if (r.status === 404) {
        setState("Visit feed is off on the server (DEMO_CONSUMER_KEY not set)", "err");
        feedOff = true;
        break;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { events, next } = await r.json();
      for (const ev of events) {
        const entry = apply(register, ev);
        fresh.add(entry.id);
        await sendAnswer(entry).catch(() => {});
      }
      cursor = next || cursor;
      more = events.length === 50;
      if (events.length) {
        save();
        render();
      }
    }
    // Retry answers that did not reach the server (network blip).
    for (const e of Object.values(register)) if (!e.answered) await sendAnswer(e).catch(() => {});
    if (!feedOff) setState(`Live · checked ${new Date().toLocaleTimeString()}`, "live");
  } catch {
    setState("Network problem, retrying…", "err");
  }
  timer = setTimeout(poll, POLL_MS);
}

function render() {
  if (!key()) return askKey();
  const counts = hmisCounts(register, month());
  const tiles = [
    ["newborn_visits", "Newborn home visits (HBNC)"],
    ["anc_visits", "Pregnancy home visits (ANC)"],
    ["low_weight_babies", "Babies under 2.5 kg"],
    ["referrals", "Referrals"],
    ["danger_found", "Visits with danger signs"],
  ];
  const entries = Object.values(register).sort((a, b) => (b.received_at + b.event.visit.confirmed_at).localeCompare(a.received_at + a.event.visit.confirmed_at));
  const typedSaved = entries.reduce((n, e) => n + e.filled, 0);
  main.innerHTML = `
    <h2>HMIS this month (${month()}) <span class="muted">counted automatically from the feed</span></h2>
    <div class="tiles">${tiles.map(([k, label]) => `<div class="tile${lastCounts && lastCounts[k] !== counts[k] ? " bump" : ""}"><div class="n">${counts[k]}</div><div class="l">${label}</div></div>`).join("")}</div>
    <h2>Visits received <span class="muted">${entries.length} visits · ${typedSaved} fields filled automatically · 0 typed</span></h2>
    <div class="tablewrap">${entries.length ? table(entries) : `<div class="empty">Waiting for the first visit… Save a visit on the ASHA Kural phone and it appears here within a few seconds.</div>`}</div>
    <p class="rules"><b>This PHC's own checks:</b> a baby under 2.0 kg must be referred · a "refer" danger sign needs a referral. Each answer goes back to the ASHA's phone.</p>`;
  lastCounts = counts;
  fresh.clear();
}

function table(entries) {
  const head = `<tr><th>Check</th>${COLUMNS.map(([, label]) => `<th>${esc(label)}</th>`).join("")}<th>Auto-filled</th></tr>`;
  const rows = entries.map((e) => {
    const cells = COLUMNS.map(([k]) => (e.row[k] == null ? `<td class="blank">–</td>` : `<td>${esc(e.row[k])}</td>`)).join("");
    const check = `<span class="pill ${e.status}" title="${esc(e.reason ?? "")}">${e.status === "accepted" ? "✓ Accepted" : `✗ ${esc(e.reason)}`}</span>${e.updated ? `<span class="pill upd">updated</span>` : ""}`;
    return `<tr class="${fresh.has(e.id) ? "new" : ""} ${e.status}"><td>${check}</td>${cells}<td class="auto">${e.filled} fields</td></tr>`;
  });
  return `<table>${head}${rows.join("")}</table>`;
}

document.getElementById("reset").onclick = () => {
  register = {};
  cursor = "";
  lastCounts = null;
  save();
  render();
  poll();
};

render();
poll();
