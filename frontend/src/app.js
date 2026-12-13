// Screens and navigation (hash routes):
//   #/                      visits due today + other mothers
//   #/new                   new birth: open an HBNC card (Annexure 1a)
//   #/b/<id>                mother/baby card and visit plan
//   #/b/<id>/edit           correct the card
//   #/visit/<id>/<day>      HBNC form for that visit day
//   #/dev                   speech test (Phase 0)
//   #/anm                   supervisor (ANM) screen: the home screen of an ANM login
// Before any screen: the login (auth.js). Each person's records are in their own store on the phone.
import { extractCard } from "./card_voice.js";
import { ANNEX_1A, DISCHARGE_ROW, PROFILE_FIELDS, SCHEDULE_FIELDS, blankCard, cardAnswer, cardRecord, carriedAnswers, carriedDeath, cleanCard, validateCard } from "./beneficiary.js";
import { extractField, extractSection } from "./extract_client.js";
import { numbersIn, parseSection } from "./rules_parser.js";
import { parseVisit } from "./whole_visit.js";
import { clearCrumbs, crumb, readCrumbs, startCrumbs } from "./crumbs.js";
import { checkDanger } from "./danger_rules.js";
import { h, micIcon, renderField, renderSection } from "./form_renderer.js";
import { averageOf, fastBreathing } from "./breath.js";
import { buildPdfForBaby, canvasTextImage, loadPdfLib } from "./pdf_fill.js";
import { makeRecordPdf } from "./record_pdf.js";
import { ANC_TEMPLATE_ID, actionableVisit, babyDay, isAnc, isoDate, nextVisit, pregnancyWeek, visitPlan } from "./schedule.js";
import { ANC_CARD, ANC_SCHEDULE_FIELDS, blankAncCard, cleanAncCard, pregnancyLine, validateAncCard } from "./anc.js";
import { getPlace, hasPlace, mapLink, proofText } from "./proof.js";
import { teamBoard, teamTotals } from "./team_board.js";
import { audioFor, autoAdvance, pickVoice, setVisitMode, spokenQuestion, stepDanger, stepFields, stepIndex, visitMode } from "./step_mode.js";
import { L, LANGS, applyLang, currentLang, setUiLang, uiLang } from "./i18n.js";
import * as store from "./store.js";
import { authHeaders, cleanPhone, currentUser, knownAccounts, login, logout } from "./auth.js";
import { onSyncChange, refreshPartnerStatus, syncNow } from "./sync.js";
import { fieldsByKey, isVisible, skipReason, validateValues } from "./validation.js";
import { createRecognizer, createRecorder, createSession, recordingSupported, speechSupported, transcribeOnServer } from "./voice.js";
import { FG_MODEL, FG_TEMPLATE, fgAvailable, fgDownloaded, fgEnabled, fgFillSection, fgFits, loadFg, setFgEnabled, unloadFg } from "./fg_extract.js";
import { NET_MODES, cloudAllowed, cloudFailed, cloudRecovered, cloudResting, netMode, onNetModeChange, setNetMode, useCloud } from "./net_mode.js";
import { BACKUP, ENGLISH_MODEL, MODELS, chosenModel, clearGpuFailure, deviceInfo, englishModel, isDownloaded, loadWhisper, preferredModel, setPreferredModel, toMono16k, transcribeOnDevice, voiceModelFor, warmOfflineFiles } from "./whisper.js";

const app = document.getElementById("app");
// Speech errors that mean "use the keyboard mic instead" (offline, blocked or missing service).
// Testing tools (reset demo data, speech test, voice details) are hidden from the ASHA.
// Turn on: tap the version line in "More" 5 times, or open the app with ?tools=1.
const TOOLS_KEY = "asha-saathi-tools";
const APP_VERSION = "1.15.3";
function toolsOn() {
  try {
    if (new URLSearchParams(location.search).get("tools") === "1") localStorage.setItem(TOOLS_KEY, "1");
    return localStorage.getItem(TOOLS_KEY) === "1";
  } catch {
    return false;
  }
}
function setTools(on) {
  try {
    if (on) localStorage.setItem(TOOLS_KEY, "1");
    else localStorage.removeItem(TOOLS_KEY);
  } catch {
    /* ignore */
  }
  document.documentElement.classList.toggle("tools", on);
}

// "Install app": Chrome fires beforeinstallprompt when the PWA can be installed (HTTPS, manifest, SW).
let installPrompt = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  document.querySelectorAll(".install-app").forEach((b) => (b.hidden = false));
});
addEventListener("appinstalled", () => {
  installPrompt = null;
  document.querySelectorAll(".install-app").forEach((b) => (b.hidden = true));
});
async function installApp() {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  document.querySelectorAll(".install-app").forEach((b) => (b.hidden = true));
}

// Server speech-to-text settings from /api/health (null = use the phone's own speech).
// Remembered on the phone: an app opened with no signal still knows the server can listen once the
// signal is back (else voice fell back to the phone's own speech, which says "needs internet").
const STT_KEY = "asha-kural-server-stt";
let SERVER_STT = (() => {
  try {
    return JSON.parse(localStorage.getItem(STT_KEY) ?? "null");
  } catch {
    return null;
  }
})();
let EMERGENCY = "108";
async function loadServerConfig() {
  if (!navigator.onLine) return false;
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    const j = await r.json();
    SERVER_STT = j.stt && j.stt.provider !== "browser" ? j.stt : null;
    if (j.emergency_number) EMERGENCY = j.emergency_number;
    try {
      localStorage.setItem(STT_KEY, JSON.stringify(SERVER_STT));
    } catch {
      /* private mode */
    }
    return true;
  } catch {
    return false; // offline or server down: keep the last known setting
  }
}
/** Signal back: the network is often not ready at once (Android), so try a few times. */
async function reloadServerConfig() {
  for (const wait of [0, 3000, 10000, 30000]) {
    await new Promise((r) => setTimeout(r, wait));
    if (await loadServerConfig()) return;
  }
}
const KEYBOARD_ERRORS = new Set(["network", "service-not-allowed", "language-not-supported", "unsupported", "not-allowed", "audio-capture"]);
/** Replace the screen; accepts nested arrays and skips null/false. */
const show = (...nodes) => app.replaceChildren(...nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
let template;
let FIELDS;

const HBNC_ID = "hbnc_home_visit";
/** Which form a record belongs to (records from before the ANC form have no `program`: HBNC). */
const programOf = (b) => b?.program ?? HBNC_ID;
const ancOn = () => template?.template_id === ANC_TEMPLATE_ID;
/** "Day 7" / "ANC 2": a visit's name in the open form (template `visit_label`). */
const VISIT_EN = (d, tid = template?.template_id) => (tid === ANC_TEMPLATE_ID ? `ANC ${d}` : `Day ${d}`);
const DAY_LABEL_TA = (d) => (ancOn() ? `கர்ப்ப பரிசோதனை ${d}` : `நாள் ${d}`);
const SERIES_EN = () => (ancOn() ? "ANC check-ups" : "HBNC visits");
const STATUS = {
  due: { ta: "இன்று", en: "Due today" },
  overdue: { ta: "தாமதம்", en: "Overdue" },
  done: { ta: "முடிந்தது", en: "Done" },
  upcoming: { ta: "வரவிருக்கிறது", en: "Upcoming" },
  missed: { ta: "தவறியது", en: "Missed" },
};

function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function chip(status) {
  // ANC check-ups are due over weeks, not on one day.
  const s = status === "due" && ancOn() ? { ta: "இப்போது", en: "Due now" } : STATUS[status];
  return h("span", { class: `chip ${status}` }, `${s.ta} · ${s.en}`);
}

function toast(msg) {
  const el = h("div", { class: "toast", role: "status" }, msg);
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

async function doneDays(beneficiaryId) {
  return [...store.latestPerDay(await store.visitsFor(beneficiaryId)).keys()];
}

// ---------- Home: visits due today ----------

async function renderHome() {
  const today = isoDate();
  // Only the open form's people: newborn cards for HBNC, pregnant women for ANC.
  const people = (await store.getAll("beneficiaries")).filter((b) => programOf(b) === template.template_id);
  const rows = [];
  for (const b of people) {
    const done = await doneDays(b.id);
    rows.push({ b, act: actionableVisit(b, done, today), next: nextVisit(b, done, today), day: isAnc(b) ? pregnancyWeek(b.lmp_date, today) : babyDay(b.delivery_date, today) });
  }
  const due = rows.filter((r) => r.act).sort((a, b) => (a.act.status === "overdue") - (b.act.status === "overdue") || a.act.day - b.act.day);
  const rest = rows.filter((r) => !r.act).sort((a, b) => (a.next?.date ?? "9").localeCompare(b.next?.date ?? "9"));

  const card = (r) =>
    h(
      "a",
      { class: "card person", href: r.act ? `#/visit/${r.b.id}/${r.act.day}` : `#/b/${r.b.id}` },
      h("div", { class: "row" }, h("strong", {}, r.b.mother_name), r.act ? chip(r.act.status) : null),
      h(
        "div",
        { class: "muted" },
        r.act
          ? `${DAY_LABEL_TA(r.act.day)} · ${VISIT_EN(r.act.day)} visit · ${isAnc(r.b) ? `${r.day} weeks pregnant` : `baby is on day ${r.day}`} · ${r.b.village}`
          : r.next
            ? `Next: ${VISIT_EN(r.next.day)} on ${fmtDate(r.next.date)} · ${r.b.village}`
            : `${SERIES_EN()} complete · ${r.b.village}`,
      ),
    );

  // Demo mothers are seeded relative to the day they were created; a day later the plan looks wrong.
  const seededOn = (await store.get("meta", "seeded_on"))?.value;
  const resetDemo = async () => {
    if (!confirm("Reset demo data? All mothers and visits on this phone will be deleted, including new births you added.")) return;
    await seedDemoForMe({ force: true });
    toast("Demo data reset");
    route();
  };
  const staleBanner =
    toolsOn() && seededOn && seededOn !== today
      ? h("div", { class: "card stale-banner" }, h("span", {}, `Demo data is from ${fmtDate(seededOn)}. Reset it so today's visits are correct.`), h("button", { class: "secondary", onclick: resetDemo }, "Reset demo data"))
      : null;

  // Without the model, voice in a no-signal village falls back to the keyboard mic: ask once, early.
  await refreshOnDevice().catch(() => {});
  const voiceBanner = ON_DEVICE.ready
    ? null
    : h(
        "div",
        { class: "card voice-setup-banner" },
        h("span", {}, h("strong", { class: "ta" }, "🎤 இணையம் இல்லாமல் பேச"), h("span", { class: "en" }, "Speak even with no internet: download offline voice once, on Wi-Fi.")),
        h("a", { class: "button", href: "#/voice-setup" }, "Set up"),
      );

  const ashaName = currentUser()?.name ?? people.find((b) => b.asha_name)?.asha_name;
  const overdue = due.filter((r) => r.act.status === "overdue").length;
  const stat = (n, ta, en, cls = "") => h("div", { class: `stat ${cls}` }, h("strong", {}, String(n)), h("span", { class: "ta" }, ta), h("span", { class: "en" }, en));

  show(
    h(
      "section",
      { class: "hello" },
      // The ASHA's own app at first sight: an ASHA on a home visit with a mother and baby (assets/asha-visit.webp, AI-generated).
      h(
        "div",
        { class: "hello-hero", role: "img", "aria-label": "An ASHA worker on a home visit, writing in her register while a mother holds her baby" },
        h(
          "div",
          { class: "hello-name" },
          h("span", { class: "greet" }, `${L("வணக்கம்", "Hello")}${ashaName ? `, ${ashaName}` : ""} 🙏`),
          h("span", { class: "en" }, `ASHA${currentUser()?.area ? ` · ${currentUser().area}` : ""} · ${fmtDate(today)}`),
          h("span", { class: "hello-tag" }, L("ஒவ்வொரு வீட்டு வாசலிலும் ஆஷாவின் அக்கறை", "An ASHA's care at every doorstep")),
        ),
      ),
      formSwitcher(),
      h(
        "div",
        { class: "stats" },
        stat(due.length - overdue, ancOn() ? "இப்போது" : "இன்று", ancOn() ? "Due now" : "Due today"),
        stat(overdue, "தாமதம்", "Overdue", overdue ? "amber" : ""),
        stat(SYNC_STATE.pending, "காத்திருப்பு", "Waiting to send", SYNC_STATE.pending ? "amber" : ""),
      ),
    ),
    staleBanner,
    voiceBanner,
    h(
      "a",
      { class: "speak-section new-birth", href: "#/new" },
      h("span", { class: "speak-dot plus", "aria-hidden": "true" }, "+"),
      ancOn()
        ? h("span", { class: "speak-text" }, h("span", { class: "ta" }, "புதிய கர்ப்பிணி"), h("span", { class: "en" }, "New pregnancy · open an ANC card"))
        : h("span", { class: "speak-text" }, h("span", { class: "ta" }, "புதிய பிறப்பு"), h("span", { class: "en" }, "New birth · open an HBNC card")),
    ),
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "இன்றைய வருகைகள்"), h("span", { class: "en" }, "Visits due today")),
    due.length ? due.map(card) : h("p", { class: "card muted" }, "இன்று வருகை இல்லை · No visits due today."),
    rest.length ? h("h2", { class: "screen-title" }, h("span", { class: "ta" }, ancOn() ? "மற்ற கர்ப்பிணிகள்" : "மற்ற தாய்மார்கள்"), h("span", { class: "en" }, ancOn() ? "Other pregnant women" : "Other mothers")) : null,
    rest.map(card),
    h(
      "section",
      { class: "card more" },
      h("div", { class: "more-title" }, "More · மேலும்"),
      h("button", { class: "install-app", hidden: !installPrompt, onclick: installApp }, "📲 Install app · செயலியாக நிறுவு"),
      h("a", { href: "#/voice-setup", class: "more-row" }, h("span", {}, "🎤 Offline voice"), h("span", { class: "muted small" }, !ON_DEVICE.ready ? "Not set up" : englishVoiceMissing(voiceLang()) ? "Tamil ready · English: not set up" : "Ready ✓")),
      accountRow(),
      toolsOn() ? h("div", { class: "more-title tools-title" }, "Testing tools") : null,
      toolsOn() ? h("button", { class: "more-row", type: "button", onclick: resetDemo }, h("span", {}, "↺ Reset demo data"), h("span", { class: "muted small" }, "this phone")) : null,
      toolsOn() ? h("a", { href: "#/dev", class: "more-row" }, h("span", {}, "🧪 Speech test"), h("span", { class: "muted small" }, "")) : null,
      versionLine(),
    ),
  );
}

/** Who is logged in, and Log out (her records stay on the phone for her next login). */
function accountRow() {
  const u = currentUser();
  return h(
    "button",
    {
      class: "more-row",
      type: "button",
      onclick: () => {
        if (!confirm(L("வெளியேறவா? உங்கள் பதிவுகள் இந்த போனில் இருக்கும்.", "Log out? Your records stay on this phone for your next login."))) return;
        logout();
        location.hash = "#/";
        location.reload();
      },
    },
    h("span", {}, `👤 ${u?.name ?? ""} · ${u?.role === "anm" ? "ANM" : "ASHA"}`),
    h("span", { class: "muted small" }, L("வெளியேறு", "Log out")),
  );
}

/** The synthetic demo mothers, as this ASHA's own (her name, her own ids). */
function seedDemoForMe({ force = false } = {}) {
  const u = currentUser();
  return store.seedDemo({ force, template, ashaName: u?.name, userId: u?.id });
}

// ---------- Login ----------

function renderLogin(message = "") {
  const phone = h("input", { type: "tel", inputmode: "numeric", autocomplete: "username", maxlength: "14", placeholder: "98765 43210", "aria-label": "Mobile number" });
  const pin = h("input", { type: "password", inputmode: "numeric", autocomplete: "current-password", maxlength: "4", "aria-label": "PIN" });
  const error = h("p", { class: "error", role: "alert" }, message);
  const btn = h("button", { type: "submit" }, L("உள்நுழை", "Log in"));
  const pick = (number, demoPin = "") => {
    phone.value = number;
    pin.value = demoPin;
    (demoPin ? btn : pin).focus();
  };
  const go = async (e) => {
    e?.preventDefault();
    btn.disabled = true;
    error.textContent = "";
    try {
      await login(phone.value, pin.value);
      location.hash = "#/";
      location.reload(); // start clean with this person's own records
    } catch (err) {
      error.textContent = err.message;
      btn.disabled = false;
      pin.value = "";
      pin.focus();
    }
  };
  const chip = (a, note) =>
    h(
      "button",
      { type: "button", class: "login-chip", onclick: () => pick(a.phone, a.pin) },
      h("strong", {}, a.name),
      h("span", { class: "muted small" }, `${a.role === "anm" ? "ANM" : "ASHA"} · ${note ?? a.area ?? ""}`),
      a.pin ? h("span", { class: "small" }, `📱 ${a.phone} · PIN ${a.pin}`) : null,
    );
  const known = knownAccounts();
  const demoBox = h("div", { class: "login-demo" });
  if (navigator.onLine) {
    fetch("/api/demo/accounts")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        // Demo login: every synthetic account with its PIN (ASHA and ANM), tap to fill both.
        if (list.length)
          demoBox.replaceChildren(
            h("div", { class: "muted small" }, L("டெமோ கணக்குகள் (மாதிரி) · தட்டினால் எண்ணும் PIN-உம் நிரம்பும்", "Demo logins (synthetic) · tap to fill number and PIN")),
            ...list.map((a) => chip(a)),
          );
      })
      .catch(() => {});
  }
  show(
    h(
      "section",
      { class: "login" },
      h("div", { class: "hello-hero login-hero", role: "img", "aria-label": "An ASHA worker on a home visit with a mother and baby" }, h("div", { class: "hello-name" }, h("span", { class: "greet" }, "ASHA Kural"), h("span", { class: "hello-tag" }, L("ஒவ்வொரு வீட்டு வாசலிலும் ஆஷாவின் அக்கறை", "An ASHA's care at every doorstep")))),
      known.length
        ? h("div", { class: "card login-known" }, h("div", { class: "muted small" }, L("இந்த போனில் முன்பு உள்நுழைந்தவர்கள்", "Logged in on this phone before (works offline)")), known.map((a) => chip(a, a.area)))
        : null,
      h(
        "form",
        { class: "card login-form", onsubmit: go },
        h("label", {}, h("span", {}, L("மொபைல் எண்", "Mobile number")), phone),
        h("label", {}, h("span", {}, L("4 இலக்க PIN", "4-digit PIN")), pin),
        btn,
        error,
        h("p", { class: "muted small" }, navigator.onLine ? L("முதல் முறை உள்நுழைய இணையம் வேண்டும்.", "The first login on a phone needs internet.") : L("இணையம் இல்லை: இந்த போனில் முன்பு உள்நுழைந்திருந்தால் மட்டும்.", "No internet: works only if you logged in on this phone before.")),
      ),
      demoBox,
    ),
  );
  (known.length === 1 ? (pick(known[0].phone), pin) : phone).focus();
}

/** "ASHA Kural 1.6": tapping it 5 times turns the hidden testing tools on or off. */
function versionLine() {
  let taps = 0;
  let timer = null;
  return h(
    "div",
    {
      class: "version-line",
      onclick: () => {
        taps++;
        clearTimeout(timer);
        timer = setTimeout(() => (taps = 0), 1500);
        if (taps < 5) return;
        taps = 0;
        const on = !toolsOn();
        setTools(on);
        toast(on ? "Testing tools on" : "Testing tools off");
        route();
      },
    },
    `ASHA Kural ${APP_VERSION}`,
  );
}

// ---------- Forms: one app for every ASHA form; each form is a template (assets/forms.json) ----------

let FORMS = { default: "hbnc_home_visit", forms: [] };
const FORM_KEY = "asha-kural-form";
const chosenFormId = () => {
  try {
    return localStorage.getItem(FORM_KEY);
  } catch {
    return null;
  }
};
const activeForm = () => {
  const ready = FORMS.forms.filter((f) => f.status === "ready");
  return ready.find((f) => f.id === chosenFormId()) ?? ready.find((f) => f.id === FORMS.default) ?? FORMS.forms[0];
};
/** Open another form: the app loads that form's template (questions, danger signs, schedule). */
function switchForm(formId, hash = "#/") {
  try {
    localStorage.setItem(FORM_KEY, formId);
  } catch {
    /* storage blocked: this page only */
  }
  location.hash = hash;
  location.reload();
}
/** The form a record belongs to, from its template id. */
const formForTemplate = (tid) => FORMS.forms.find((f) => f.template_id === tid || (!f.template_id && tid === HBNC_ID && f.id === FORMS.default));

function formSwitcher() {
  const f = activeForm();
  if (!f) return null;
  return h(
    "button",
    { class: "form-switch", type: "button", onclick: openFormPicker, "aria-label": "Change form" },
    h("span", { class: "form-icon" }, f.icon),
    h("span", { class: "form-names" }, h("span", { class: "en" }, "Form you are filling · படிவம்"), h("strong", { class: "ta" }, f.name_ta), h("span", { class: "en" }, f.name_en)),
    h("span", { class: "form-change" }, "Change ▾"),
  );
}

// ---------- App language (setting; see i18n.js) ----------

/** Voice listens in the app language: English mode = English, Tamil mode = the form's language. */
function voiceLang() {
  return currentLang() === "en" ? "en-IN" : template?.language?.primary ?? "ta-IN";
}
const LANG_NAME = { "ta-IN": "Tamil", "en-IN": "English", "hi-IN": "Hindi" };

function showLangButton() {
  const btn = document.getElementById("lang");
  if (!btn) return;
  const cur = LANGS.find((l) => l.id === currentLang());
  btn.textContent = `🌐 ${cur.id === "en" ? "EN" : cur.name}`;
  btn.setAttribute("aria-label", "Language");
}

function openLangPicker({ firstRun = false } = {}) {
  if (document.querySelector(".lang-sheet")) return;
  const close = () => {
    sheet.remove();
    backdrop.remove();
  };
  const choose = (l) => {
    if (!l.ready) return toast(`${l.note}: coming soon.`);
    setUiLang(l.id);
    showLangButton();
    close();
    route(); // render again in the new language
  };
  const row = (l) =>
    h(
      "button",
      { type: "button", class: `form-option${l.id === currentLang() && !firstRun ? " current" : ""}${l.ready ? "" : " soon"}`, onclick: () => choose(l) },
      h("span", { class: "form-names" }, h("strong", {}, l.name), h("span", { class: "en" }, l.note)),
      h("span", { class: `chip ${l.ready ? "" : "missed"}` }, l.ready ? (l.id === currentLang() && !firstRun ? "✓" : "Choose") : "Soon"),
    );
  const backdrop = h("div", { class: "voice-backdrop", onclick: firstRun ? () => choose(LANGS[0]) : close });
  const sheet = h(
    "div",
    { class: "voice-panel form-sheet lang-sheet", role: "dialog", "aria-label": "Language", "data-keep-lang": "" },
    h("div", { class: "voice-title" }, h("span", {}, "மொழி · Language"), h("span", { class: "en" }, firstRun ? "Choose the app language. You can change it any time from 🌐 at the top." : "App language for screens, forms and voice.")),
    ...LANGS.map(row),
  );
  document.body.append(backdrop, sheet);
}

function openFormPicker() {
  const close = () => {
    sheet.remove();
    backdrop.remove();
  };
  const row = (f) => {
    const ready = f.status === "ready";
    const current = f.id === activeForm()?.id;
    return h(
      "button",
      {
        type: "button",
        class: `form-option${current ? " current" : ""}${ready ? "" : " soon"}`,
        onclick: () => {
          if (!ready) return toast(`${f.name_en}: coming soon.`);
          close();
          if (!current) switchForm(f.id);
        },
      },
      h("span", { class: "form-icon" }, f.icon),
      h("span", { class: "form-names" }, h("strong", { class: "ta" }, f.name_ta), h("span", { class: "en" }, f.name_en), h("span", { class: "en" }, f.detail_en)),
      h("span", { class: `chip ${ready ? "" : "missed"}` }, current ? "✓ Open" : ready ? "Open" : "விரைவில் · Soon"),
    );
  };
  const backdrop = h("div", { class: "voice-backdrop", onclick: close });
  const sheet = h(
    "div",
    { class: "voice-panel form-sheet", role: "dialog", "aria-label": "Choose a form" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, "படிவத்தைத் தேர்ந்தெடுங்கள்"), h("span", { class: "en" }, "Choose a form · one app for every ASHA form")),
    ...FORMS.forms.map(row),
    h("p", { class: "muted small" }, "Each form is one template (questions, voice words, danger signs, official PDF), so a new form needs no new app. Ready now: newborn visits (HBNC) and pregnancy check-ups (ANC)."),
    h("div", { class: "voice-actions" }, h("button", { type: "button", class: "link", onclick: close }, "Close")),
  );
  document.body.append(backdrop, sheet);
}

// ---------- Beneficiary card + plan ----------

/**
 * The Annexure 1a card as on the official form: every field, same order and English wording, "—" when empty.
 * `collapsed` (visit screen): a one-line header that opens to the full card.
 */
function cardSummary(b, { collapsed = false } = {}) {
  if (isAnc(b)) return ancCardSummary(b, { collapsed });
  // Three cells per row, like the paper card; the discharge row starts with its title.
  const cells = ANNEX_1A.flatMap((f) => [
    f.key === "discharge_date_mother" ? h("div", { class: "card-cell row-title" }, h("span", { class: "muted" }, DISCHARGE_ROW)) : null,
    h("div", { class: "card-cell" }, h("span", { class: "muted" }, f.short ?? f.en), h("strong", {}, cardAnswer(f, b[f.key]))),
  ]);
  const title = h("div", { class: "muted small" }, "Mother-Newborn Home Visit Card");
  if (!collapsed) return h("div", { class: "card summary" }, title, h("div", { class: "card-grid" }, cells));
  const place = ANNEX_1A.find((f) => f.key === "delivery_place");
  return h(
    "details",
    { class: "card summary" },
    h("summary", {}, title, h("div", {}, `${b.mother_name} · ${cardAnswer({ kind: "date" }, b.delivery_date)} · ${cardAnswer(place, b.delivery_place)}`)),
    h("div", { class: "card-grid" }, cells),
  );
}

function ancCardSummary(b, { collapsed = false } = {}) {
  const fields = ANC_CARD.filter((f) => !(f.hideIf && Object.entries(f.hideIf).every(([k, v]) => b[k] === v)));
  const cells = fields.map((f) => h("div", { class: "card-cell" }, h("span", { class: "muted" }, f.en), h("strong", {}, cardAnswer(f, b[f.key]))));
  const { week, month } = pregnancyLine(b, isoDate());
  const title = h("div", { class: "muted small" }, `Pregnancy card · ${week} weeks (month ${month})`);
  if (!collapsed) return h("div", { class: "card summary" }, title, h("div", { class: "card-grid" }, cells));
  return h("details", { class: "card summary" }, h("summary", {}, title, h("div", {}, `${b.mother_name} · EDD ${cardAnswer({ kind: "date" }, b.edd)}`)), h("div", { class: "card-grid" }, cells));
}

/** A record of the other form (e.g. opened from a link): open that form first. */
function ensureFormFor(b) {
  if (programOf(b) === template.template_id) return false;
  const f = formForTemplate(programOf(b));
  if (f) switchForm(f.id, location.hash);
  return true;
}

async function renderBeneficiary(id) {
  const b = await store.get("beneficiaries", id);
  if (!b) return notFound();
  if (ensureFormFor(b)) return;
  const done = await doneDays(id);
  const plan = visitPlan(b, done);
  const act = actionableVisit(b, done, isoDate());
  const next = nextVisit(b, done, isoDate());
  show(
    h("a", { href: "#/", class: "back" }, "← Visits"),
    h("h2", { class: "screen-title" }, b.mother_name),
    act
      ? h("a", { class: "button start-visit", href: `#/visit/${id}/${act.day}` }, `▶ ${DAY_LABEL_TA(act.day)} · Start ${VISIT_EN(act.day)} visit`)
      : h("p", { class: "card muted" }, next ? `Next visit: ${VISIT_EN(next.day)} on ${fmtDate(next.date)} · அடுத்த வருகை` : `${SERIES_EN()} complete`),
    cardSummary(b),
    h(
      "div",
      { class: "pdf-actions" },
      h("a", { class: "button secondary", href: `#/b/${id}/edit` }, "✏ Edit card · திருத்து"),
      syncLine(id, "beneficiaries"),
    ),
    pdfButtons(b, null),
    h(
      "div",
      { class: "card" },
      h("div", { class: "muted small" }, SERIES_EN()),
      plan.map((v) =>
        h(
          "a",
          { class: "plan-row", href: v.status === "upcoming" || v.status === "missed" ? null : `#/visit/${id}/${v.day}` },
          h("span", {}, v.due_by ? `${VISIT_EN(v.day)} · ${fmtDate(v.date)} to ${fmtDate(v.due_by)}` : `Day ${v.day} · ${fmtDate(v.date)}`),
          chip(v.status),
        ),
      ),
    ),
  );
}

// ---------- Voice panel (visit sections, single questions, new-birth card) ----------

/**
 * Speak (or type) one answer or a whole section. Engines: Whisper on this phone (offline), server
 * speech-to-text, the phone's Web Speech, or the keyboard mic. The worker checks the text, then
 * `onTranscript(text, {lang, asr})` fills the form.
 */
function openVoicePanel({ title, subtitle, example = null, onTranscript }) {
  const lang = voiceLang(); // the app language: English mode listens in English
  const textarea = h("textarea", { rows: 3, placeholder: "பேசுங்கள் அல்லது இங்கே தட்டச்சு செய்யுங்கள் · Speak, or type here", "aria-label": "Transcript" });
  const interimEl = h("div", { class: "interim muted" });
  const statusEl = h("div", { class: "muted small voice-hint" });
  // Kept for the engines' state logic; the round mic button (orb) is what the ASHA taps.
  const stopBtn = h("button", { type: "button", class: "secondary", hidden: true }, "■ Stop");
  const againBtn = h("button", { type: "button", class: "secondary", hidden: true }, "Speak again");
  const fillBtn = h("button", { type: "button" }, "Fill form · நிரப்பு");
  const cancelBtn = h("button", { type: "button", class: "link" }, "Cancel");

  // Live voice stage (like Wispr Flow): the orb pulses and the waveform moves with her voice,
  // then "writing it down", then the words appear one by one.
  const BARS = 28;
  const wave = h("div", { class: "voice-wave", "aria-hidden": "true" }, ...Array.from({ length: BARS }, (_, i) => h("i", { style: `--i:${i}` })));
  const stateEl = h("div", { class: "voice-state", "aria-live": "polite" });
  const timerEl = h("div", { class: "voice-timer" });
  const orb = h("button", { type: "button", class: "voice-orb", "aria-label": "Stop" }, micIcon(30), h("span", { class: "orb-stop" }));
  const stage = h("div", { class: "voice-stage" }, orb, h("div", { class: "voice-meter" }, wave, h("div", { class: "voice-row" }, stateEl, timerEl)));
  const panel = h(
    "div",
    { class: "voice-panel", role: "dialog", "aria-label": "Voice input" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, title), h("span", { class: "en" }, subtitle)),
    example ? h("p", { class: "voice-example muted small", "data-keep-lang": "" }, example) : null,
    stage,
    textarea,
    interimEl,
    statusEl,
    h("div", { class: "voice-actions" }, cancelBtn, fillBtn),
  );
  const backdrop = h("div", { class: "voice-backdrop" });
  document.body.append(backdrop, panel);
  const setState = (st, text) => {
    panel.dataset.state = st;
    stateEl.textContent = text;
    orb.setAttribute("aria-label", st === "listen" ? "Stop" : "Speak again");
  };

  // Waveform from the real microphone level (Web Audio analyser on the recording stream).
  let stopMeter = () => {};
  let meterCtx = null; // made during her tap: Chrome only lets audio start from a user gesture
  function startMeter(stream) {
    try {
      const ctx = meterCtx ?? new AudioContext();
      meterCtx = null;
      ctx.resume?.().catch(() => {});
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      const levels = new Array(BARS).fill(0);
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const x of buf) sum += x * x;
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 7);
        levels.push(lvl);
        levels.shift();
        wave.childNodes.forEach((b, i) => (b.style.transform = `scaleY(${(0.08 + levels[i] * 0.92).toFixed(3)})`));
        panel.style.setProperty("--lvl", lvl.toFixed(2));
      };
      const timer = setInterval(tick, 60); // ~16 updates a second: smooth enough, light on battery
      stopMeter = () => {
        clearInterval(timer);
        ctx.close().catch(() => {});
        panel.style.setProperty("--lvl", "0");
        wave.childNodes.forEach((b) => (b.style.transform = ""));
        stopMeter = () => {};
      };
    } catch {
      /* no Web Audio: the CSS idle animation still shows it is listening */
    }
  }

  // Words appear one by one, as if being written (Fill form uses the full text at once).
  let finalText = null;
  function reveal(text) {
    const base = textarea.value.trim();
    const words = text.split(/\s+/).filter(Boolean);
    finalText = [base, text].filter(Boolean).join(" ");
    let i = 0;
    const step = () => {
      if (typed || !panel.isConnected || finalText === null) return;
      i++;
      textarea.value = [base, words.slice(0, i).join(" ")].filter(Boolean).join(" ");
      if (i < words.length) setTimeout(step, 55);
      else finalText = null;
    };
    step();
  }

  let typed = false;
  textarea.addEventListener("input", () => (typed = true));

  // Engine 0: Whisper on this phone (offline; model downloaded in "Offline voice").
  // Engine 1: server speech-to-text (Groq Whisper now, Sarvam later): record a clip, upload, show text.
  // English mode with only the Tamil model: it would write English in Tamil letters, so not offline.
  const noEnglish = englishVoiceMissing(lang);
  // The AI switch (net_mode.js) decides: server first when useCloud() (Auto with internet, or Online),
  // else the phone. "Always on-device" is a testing-tools switch only (a setting left on from a test
  // made a phone run the model online and crash). The server is still the last resort when the phone
  // has no voice model, unless the switch is on Offline.
  const onDevice = ON_DEVICE.ready && !noEnglish && recordingSupported() && (!useCloud() || (ON_DEVICE.always && toolsOn()));
  const useServer = !onDevice && Boolean(SERVER_STT) && cloudAllowed() && recordingSupported();
  const useRecorder = onDevice || useServer;
  let asr = onDevice ? `whisper-on-device:${ON_DEVICE.model}` : useServer ? `${SERVER_STT.provider}:${SERVER_STT.model}` : `web-speech:${lang}`;
  crumb("voice panel open", `${asr} · ${lang}`);
  if (onDevice) {
    // Warm up, while she speaks, the model that will really write it down (English mode may use another).
    voiceModelFor(lang, ON_DEVICE.model).then((k) => {
      crumb("voice model loading", k);
      return loadWhisper(k).then(() => crumb("voice model loaded", k));
    }).catch((e) => crumb("voice model failed", e.message));
  }
  const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const makeRecorder = () =>
    createRecorder({
      maxSeconds: SERVER_STT?.max_seconds ?? 60,
      onStart: (stream) => {
        crumb("recording started");
        setState("listen", `பேசுங்கள் · Listening (${LANG_NAME[lang] ?? lang})… tap the mic when done`);
        statusEl.textContent = "";
        startMeter(stream);
      },
      onTick: (s) => {
        timerEl.textContent = `${fmtSecs(s)} / ${fmtSecs(SERVER_STT?.max_seconds ?? 60)}`;
      },
      onError: (msg) => {
        crumb("recording error", msg);
        stopMeter();
        keyboardMode(msg);
      },
      onStop: async (blob) => {
        crumb("recording stopped", `${Math.round((blob?.size ?? 0) / 1024)} KB`);
        stopMeter();
        panel.classList.remove("listening");
        stopBtn.hidden = true;
        setState("think", "எழுதுகிறது · Writing it down…");
        statusEl.textContent = onDevice ? "On this phone, offline · this can take a little while" : "";
        try {
          let text;
          if (onDevice) {
            const audio = await toMono16k(blob);
            crumb("on-phone voice: writing", `${ON_DEVICE.model} · ${(audio.length / 16000).toFixed(1)} s`);
            const r = await transcribeOnDevice(audio, { lang, model: ON_DEVICE.model });
            crumb("on-phone voice: done", `${r.model} · ${r.seconds?.toFixed?.(1) ?? "?"} s`);
            text = r.text;
            asr = `whisper-on-device:${r.model}`;
            if (r.fellBack) refreshOnDevice(); // the next clip goes straight to the backup model
          }
          else {
            try {
              crumb("server voice: sending");
              text = await transcribeOnServer(blob, { lang });
              cloudRecovered();
              crumb("server voice: done", `${text?.length ?? 0} letters`);
            } catch (err) {
              crumb("server voice failed", err.message);
              cloudFailed(err); // Auto: the next clips go to the phone for a short while
              // Server busy, rate-limited or asleep: use the same clip on the phone if the model is here.
              if (!ON_DEVICE.ready) throw err;
              statusEl.textContent = "Server slow · writing it down on this phone instead…";
              crumb("on-phone voice: writing (server failed)", ON_DEVICE.model);
              text = (await transcribeOnDevice(await toMono16k(blob), { lang, model: ON_DEVICE.model })).text;
              crumb("on-phone voice: done");
              asr = `whisper-on-device:${ON_DEVICE.model}`;
            }
          }
          if (!panel.isConnected) return;
          againBtn.hidden = false;
          if (text) {
            setState("done", "சரிபார்க்கவும் · Done · check the words below");
            statusEl.textContent = "Fix any word if needed, then Fill form. Tap the mic to add more.";
            reveal(text);
          } else {
            setState("empty", "எதுவும் கேட்கவில்லை · Nothing heard · tap the mic to try again");
            statusEl.textContent = "";
          }
        } catch (err) {
          crumb("voice failed", err.message);
          if (panel.isConnected) keyboardMode(`Voice could not be written down this time.${toolsOn() ? ` (${onDevice ? "on-device" : "server"}: ${err.message})` : ""}`);
        }
      },
    });
  let recorder = null;
  function startRecording() {
    kb = false;
    panel.classList.remove("keyboard");
    panel.classList.add("listening");
    stopBtn.hidden = false;
    againBtn.hidden = true;
    // Shown until recording really starts (Chrome may first ask for the microphone).
    statusEl.className = "muted small voice-hint";
    statusEl.textContent = "";
    timerEl.textContent = "";
    setState("wait", "மைக் அனுமதி கேட்டால் Allow · Allow the microphone if Chrome asks");
    try {
      meterCtx = new AudioContext();
      meterCtx.resume?.().catch(() => {});
    } catch {
      meterCtx = null;
    }
    recorder = makeRecorder();
    recorder.start();
  }

  // Engine 2: the phone's own Web Speech (live text).
  const session = createSession({
    lang,
    onText: (fin, interim) => {
      if (!typed) textarea.value = fin;
      interimEl.textContent = interim;
    },
    onState: (st, msg, code) => {
      if (st === "error" && KEYBOARD_ERRORS.has(code)) return keyboardMode(msg);
      if (st === "listening") {
        kb = false;
        panel.classList.remove("keyboard");
      } else if (kb) return; // keep the keyboard hint visible
      const listening = st === "listening";
      stopBtn.hidden = !listening;
      againBtn.hidden = listening;
      const heard = textarea.value.trim();
      if (listening) setState("listen", `பேசுங்கள் · Listening (${LANG_NAME[lang] ?? lang})… tap the mic when done`);
      else setState(heard ? "done" : "empty", heard ? "சரிபார்க்கவும் · Done · check the words below" : msg || "Tap the mic to speak");
      statusEl.textContent = st === "error" ? msg : "";
      statusEl.className = st === "error" ? "error small" : "muted small voice-hint";
      panel.classList.toggle("listening", listening);
      if (!listening) interimEl.textContent = "";
    },
  });

  // Offline (or no speech service): the phone keyboard's own mic does the speech-to-text
  // (Gboard has offline Tamil), and the rule parser fills the form on the phone.
  let kb = false;
  function keyboardMode(reason) {
    crumb("keyboard mode", reason ?? "");
    stopMeter();
    panel.dataset.state = "keyboard";
    kb = true;
    stopBtn.hidden = true;
    againBtn.hidden = !navigator.onLine;
    panel.classList.remove("listening");
    panel.classList.add("keyboard");
    interimEl.textContent = "";
    statusEl.className = "keyboard-hint";
    panel.insertBefore(statusEl, textarea); // steps first, then the box they point to
    const step = (n, ta, en) => h("li", {}, h("span", { class: "step-n" }, n), h("span", {}, h("span", { class: "ta" }, ta), h("span", { class: "en" }, en)));
    // A picture of the keyboard's top row with its mic ringed: words alone were not clear enough.
    const keyboardPic = h(
      "div",
      { class: "kb-pic", "aria-hidden": "true" },
      h("div", { class: "kb-bar" }, h("span", {}, "☺"), h("span", {}, "⚙"), h("span", {}, "…"), h("span", { class: "kb-mic" }, "🎤")),
      h("div", { class: "kb-keys", "data-keep-lang": "" }, L("அ  ஆ  இ  ஈ  உ  ஊ  எ", "q  w  e  r  t  y  u")),
    );
    statusEl.replaceChildren(...[
      h("strong", {}, cloudAllowed() ? "🎤 விசைப்பலகை மைக் மூலம் பேசுங்கள் · Speak using the keyboard mic" : "📴 இணையம் இல்லை · No internet: speak using the keyboard mic"),
      h(
        "ol",
        { class: "kb-steps" },
        step("1", "கீழே உள்ள பெட்டியைத் தட்டுங்கள்", "Tap the white box below. The keyboard opens."),
        step("2", "விசைப்பலகையின் மேலே உள்ள 🎤 ஐ அழுத்துங்கள்", "Press the 🎤 at the top of the keyboard (see picture)."),
        step("3", "தமிழில் பேசுங்கள், எழுத்து பெட்டியில் வரும்", `Speak in ${LANG_NAME[lang] ?? "your language"}. The words appear in the box.`),
        step("4", "\"நிரப்பு\" பொத்தானை அழுத்துங்கள்", "Press Fill form · நிரப்பு."),
      ),
      keyboardPic,
      h("span", { class: "muted small" }, "No 🎤 on the keyboard, or it needs internet? Just type the answers in the box."),
      !ON_DEVICE.ready
        ? h("span", { class: "small" }, "💡 Speak without the keyboard, even offline: on Wi-Fi go to Home → ", h("a", { href: "#/voice-setup", onclick: () => close() }, "Offline voice"), " and download it once.")
        : null,
      reason ? h("span", { class: "muted small" }, reason) : null,
    ].filter(Boolean));
    textarea.focus();
  }
  const close = () => {
    stopMeter();
    finalText = null;
    session.abort();
    recorder?.abort();
    panel.remove();
    backdrop.remove();
  };
  stopBtn.onclick = () => (useRecorder ? recorder?.stop() : session.stop());
  orb.onclick = () => {
    const st = panel.dataset.state;
    if (st === "listen") stopBtn.onclick();
    else if (st === "done" || st === "empty") againBtn.onclick();
  };
  againBtn.onclick = () => {
    typed = false;
    if (useRecorder) startRecording();
    else session.start();
  };
  cancelBtn.onclick = close;
  backdrop.onclick = close;
  fillBtn.onclick = () => {
    if (finalText !== null) textarea.value = finalText; // still revealing: use all of it
    const transcript = textarea.value.trim();
    if (!transcript) {
      statusEl.textContent = "Nothing heard yet. Speak or type first.";
      return;
    }
    if (kb) asr = "keyboard";
    close();
    crumb("fill form", `${transcript.length} letters`);
    onTranscript(transcript, { lang, asr });
  };
  if (useRecorder) startRecording();
  else if (!cloudAllowed() && noEnglish && ON_DEVICE.ready)
    keyboardMode(h("span", {}, "Offline English voice needs this download; you can type meanwhile. On Wi-Fi: ", h("a", { href: "#/voice-setup", onclick: () => close() }, "Offline voice → English voice (80 MB)"), "."));
  else if (!cloudAllowed()) keyboardMode(navigator.onLine ? "You're in offline mode: voice works on this phone only. Change it with the Online/Offline button at the top." : "");
  else if (!speechSupported()) keyboardMode("This browser has no speech recognition.");
  else {
    panel.classList.add("no-meter"); // the phone's own speech engine holds the mic: animated bars instead
    setState("wait", "Starting…");
    session.start();
  }
}

// ---------- New birth / edit card (Annexure 1a) ----------

/**
 * Only the ASHA's own name carries over to a new card. Village, sub-centre and block start empty:
 * every mother's card is filled fresh (spoken or typed), never guessed from the last card.
 */
async function ashaProfile() {
  if (currentUser()?.role === "asha") return { asha_name: currentUser().name };
  const saved = (await store.get("meta", "asha_profile"))?.value;
  const last = saved ?? (await store.getAll("beneficiaries")).sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0];
  return last?.asha_name ? { asha_name: last.asha_name } : {};
}

async function renderCardForm(id = null) {
  const today = isoDate();
  const before = id ? await store.get("beneficiaries", id) : null;
  if (id && !before) return notFound();
  if (before && ensureFormFor(before)) return;
  if (ancOn()) return renderAncCardForm(before);
  const hasVisits = before ? (await store.visitsFor(id)).length > 0 : false;
  const values = before ? { ...before } : blankCard(await ashaProfile(), today);
  let tried = false; // show errors only after the first Save tap
  const root = h("div", { class: "card-form" });
  // Voice: which answers came from speech ("voice" or "voice · check" for AI answers), and the words heard.
  const status = {};
  const snippets = {};
  const setManual = (k) => {
    delete status[k];
    delete snippets[k];
  };
  const voiceNote = (k) =>
    status[k] ? h("div", { class: "status" }, micIcon(13), status[k].endsWith("check") ? " check this · சரிபார்க்கவும்" : " from voice", snippets[k] ? ` “${snippets[k]}”` : "") : null;
  const fieldClass = (k) => `field ${status[k] ? "voice" : ""} ${status[k]?.endsWith("check") ? "check" : ""}`;

  const check = () => {
    const clean = cleanCard(values);
    return { clean, errors: validateCard(clean, today, { before, hasVisits }) };
  };
  const locked = (k) => hasVisits && SCHEDULE_FIELDS.includes(k);
  const label = (ta, en, req) => h("div", { class: "label" }, h("span", { class: "ta" }, ta), h("span", { class: "en" }, en, req ? " *" : ""));
  const errLine = (k) => h("div", { class: "error", "aria-live": "polite", "data-err": k });

  // What the card means for the ASHA: which visit days, and what is due now.
  const planPreview = () => {
    const { clean, errors } = check();
    if (SCHEDULE_FIELDS.some((k) => errors[k])) {
      return h("div", { class: "card plan-preview muted" }, "Choose the date, place and type of delivery to see the visit days.");
    }
    const plan = visitPlan(clean, [], today);
    const act = actionableVisit(clean, [], today);
    return h(
      "div",
      { class: "card plan-preview" },
      h("div", { class: "muted small" }, "HBNC visits for this baby · வருகை நாட்கள்"),
      h("div", { class: "plan-days" }, plan.map((v) => h("span", { class: `chip ${v.status}` }, `Day ${v.day} · ${fmtDate(v.date)}`))),
      act ? h("p", {}, h("strong", {}, `Day ${act.day} visit is ${act.status === "due" ? "due today" : "overdue"}.`), " You can start it right after saving.") : null,
    );
  };

  // Typing updates errors and the plan in place: a re-render would steal focus.
  const refreshErrors = () => {
    const { errors } = check();
    root.querySelectorAll("[data-err]").forEach((el) => (el.textContent = tried ? errors[el.dataset.err] ?? "" : ""));
    root.querySelector(".plan-preview")?.replaceWith(planPreview());
  };

  const input = (k, ta, en, { req = false, type = "text", inputmode, placeholder, hint } = {}) =>
    h(
      "div",
      { class: fieldClass(k), "data-key": k },
      label(ta, en, req),
      h("input", {
        type,
        inputmode,
        placeholder,
        value: values[k] ?? "",
        maxlength: type === "text" ? 60 : null,
        max: type === "date" ? today : null,
        disabled: locked(k),
        "aria-label": en,
        oninput: (e) => {
          values[k] = e.target.value;
          if (status[k]) {
            setManual(k);
            e.target.closest(".field").classList.remove("voice", "check");
            e.target.closest(".field").querySelector(".status")?.remove();
          }
          refreshErrors();
        },
      }),
      hint ? h("div", { class: "muted small" }, hint) : null,
      voiceNote(k),
      errLine(k),
    );

  const choices = (k, opts, ta, en, { req = false } = {}) =>
    h(
      "div",
      { class: fieldClass(k), "data-key": k },
      label(ta, en, req),
      h(
        "div",
        { class: `choices c${opts.length}`, role: "group" },
        opts.map((o) =>
          h(
            "button",
            {
              type: "button",
              class: `choice ${values[k] === o.value ? "on" : ""}`,
              "aria-pressed": values[k] === o.value ? "true" : "false",
              disabled: locked(k),
              // Tap the chosen one again to clear it.
              onclick: () => {
                values[k] = values[k] === o.value ? null : o.value;
                setManual(k);
                draw();
              },
            },
            h("span", { class: "ta" }, o.ta),
            h("span", { class: "en" }, o.en),
          ),
        ),
      ),
      voiceNote(k),
      errLine(k),
    );

  const save = async () => {
    tried = true;
    const { clean, errors } = check();
    if (Object.keys(errors).length) {
      refreshErrors();
      root.querySelector(".error:not(:empty)")?.closest(".field")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const rec = cardRecord(clean, before);
    await store.put("beneficiaries", rec);
    await store.put("meta", { key: "asha_profile", value: Object.fromEntries(PROFILE_FIELDS.map((k) => [k, rec[k]])) });
    toast(before ? "Card updated · அட்டை திருத்தப்பட்டது" : "Card saved · அட்டை சேமிக்கப்பட்டது");
    runSync();
    location.hash = `#/b/${rec.id}`;
  };

  const VOICE_FIELDS = template.card_voice?.fields ?? [];
  const LABEL = Object.fromEntries(ANNEX_1A.map((f) => [f.key, f]));
  const flashKeys = (keys) =>
    requestAnimationFrame(() => keys.forEach((k) => root.querySelector(`[data-key="${k}"]`)?.classList.add("just-filled")));
  /** Write voice answers. First pass: whatever was heard. AI pass: only empty fields, or ones this speech just filled. */
  const applyVoice = (r, { onlyKeys = null } = {}) => {
    const applied = [];
    for (const [k, v] of Object.entries(r.values)) {
      if (locked(k)) continue;
      if (onlyKeys && !onlyKeys.has(k) && values[k] !== null && values[k] !== undefined && values[k] !== "") continue;
      if (onlyKeys && onlyKeys.has(k) && values[k] === v) continue;
      values[k] = v;
      status[k] = r.needs_review.includes(k) ? "voice · check" : "voice";
      if (r.snippets[k]) snippets[k] = r.snippets[k];
      else delete snippets[k];
      applied.push(k);
    }
    return applied;
  };
  const speak = () =>
    openVoicePanel({
      title: "பிறப்பு விவரங்களைச் சொல்லுங்கள்",
      subtitle: "Speak the birth details · the card fills itself; you check it",
      example: L(
        "உதாரணம்: “அம்மா பெயர் கலா, இன்னைக்கு காலையில வீட்டுல சுகப்பிரசவம், பெண் குழந்தை, எடை இரண்டரை கிலோ, அரை மணி நேரத்துல தாய்ப்பால்”",
        "For example: “Mother's name Kala, delivered at home this morning, normal delivery, baby girl, weight 2.5 kg, breastfed within half an hour”. Tamil works too.",
      ),
      onTranscript: async (transcript) => {
        const { rules, final } = extractCard(transcript, VOICE_FIELDS, today);
        const first = applyVoice(rules);
        draw();
        flashKeys(first);
        toast(first.length ? `Filled ${first.length}: ${first.map((k) => LABEL[k]?.en ?? k).join(", ")}` : "Checking with the AI model…");
        const merged = await final;
        if (!root.isConnected) return;
        const extra = applyVoice(merged, { onlyKeys: new Set(first) });
        if (extra.length) {
          draw();
          flashKeys(extra);
          const ai = extra.filter((k) => status[k].endsWith("check"));
          if (ai.length) toast(`+${ai.length} from AI, please check: ${ai.map((k) => LABEL[k]?.en ?? k).join(", ")}`);
        } else if (!first.length) {
          toast(`Nothing filled from: “${transcript}”. Tap the answers instead.`);
        }
      },
    });

  const HINTS = { mother_name: "Made-up names only (demo)", mcts_id: "Synthetic only (demo)", birth_weight_g: "2800" };
  const fieldFor = (f) => {
    if (f.kind === "choice") return choices(f.key, f.options, f.ta, f.en, { req: f.required });
    const homeBirth = f.institutional && values.delivery_place === "home";
    if (homeBirth) {
      return h("div", { class: "field" }, label(f.ta, f.en), h("input", { type: "text", disabled: true, value: "", placeholder: "Not for a home birth", "aria-label": f.en }));
    }
    return input(f.key, f.ta, f.en, {
      req: f.required,
      type: f.kind === "date" ? "date" : "text",
      inputmode: f.kind === "weight" ? "decimal" : undefined,
      placeholder: HINTS[f.key],
      hint: f.kind === "weight" ? "Grams, or kg like 2.8" : undefined,
    });
  };

  const draw = () => {
    root.replaceChildren(
      h(
        "section",
        { class: "form-section" },
        h("h2", {}, h("span", { class: "ta" }, "தாய்-சேய் வீட்டு வருகை அட்டை"), h("span", { class: "en" }, "Mother-Newborn Home Visit Card")),
        h(
          "button",
          { type: "button", class: "mic speak-section", onclick: speak },
          h("span", { class: "speak-dot" }, micIcon(20)),
          h("span", { class: "speak-text" }, h("span", { class: "ta" }, "பிறப்பு விவரங்களைப் பேசுங்கள்"), h("span", { class: "en" }, "Speak the birth details")),
          h("span", { class: "speak-wave", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"), h("i")),
        ),
        hasVisits ? h("p", { class: "note" }, "A visit is already saved, so the date, place and mode of delivery stay as they are.") : null,
        ANNEX_1A.map(fieldFor),
      ),
      planPreview(),
      h(
        "div",
        { class: "save-bar" },
        h("a", { href: before ? `#/b/${before.id}` : "#/", class: "back" }, "Cancel"),
        h("button", { type: "button", onclick: save }, before ? "Save changes · சேமி" : "Save card · சேமி"),
      ),
    );
    refreshErrors();
  };

  show(
    h("a", { href: before ? `#/b/${before.id}` : "#/", class: "back" }, before ? `← ${before.mother_name}` : "← Visits"),
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, before ? "அட்டையைத் திருத்து" : "புதிய பிறப்பு"), h("span", { class: "en" }, before ? "Edit HBNC card" : "New birth")),
    h("p", { class: "muted small" }, "Same questions, in the same order, as the paper card in the official form. Open one for every baby born in your area (twins: one card each). * = needed to plan the visits."),
    root,
  );
  draw();
}

// ---------- New pregnancy / edit card (ANC) ----------

async function renderAncCardForm(before = null) {
  const today = isoDate();
  const hasVisits = before ? (await store.visitsFor(before.id)).length > 0 : false;
  const values = before ? { ...before } : blankAncCard(await ashaProfile());
  let tried = false;
  const status = {};
  const snippets = {};
  const root = h("div", { class: "card-form" });
  const check = () => {
    const clean = cleanAncCard(values);
    return { clean, errors: validateAncCard(clean, today, { before, hasVisits }) };
  };
  const locked = (k) => hasVisits && ANC_SCHEDULE_FIELDS.includes(k);
  const label = (ta, en, req) => h("div", { class: "label" }, h("span", { class: "ta" }, ta), h("span", { class: "en" }, en, req ? " *" : ""));
  const errLine = (k) => h("div", { class: "error", "aria-live": "polite", "data-err": k });
  const voiceNote = (k) =>
    status[k] ? h("div", { class: "status" }, micIcon(13), status[k].endsWith("check") ? " check this · சரிபார்க்கவும்" : " from voice", snippets[k] ? ` “${snippets[k]}”` : "") : null;
  const fieldClass = (k) => `field ${status[k] ? "voice" : ""} ${status[k]?.endsWith("check") ? "check" : ""}`;

  const planPreview = () => {
    const { clean, errors } = check();
    if (errors.lmp_date) return h("div", { class: "card plan-preview muted" }, "Choose the first day of her last period to see the check-up weeks and the expected delivery date.");
    const plan = visitPlan(clean, [], today);
    const act = actionableVisit(clean, [], today);
    const { week, month } = pregnancyLine(clean, today);
    return h(
      "div",
      { class: "card plan-preview" },
      h("div", {}, h("strong", {}, `${week} weeks pregnant (month ${month}) · EDD ${cardAnswer({ kind: "date" }, clean.edd)}`)),
      h("div", { class: "muted small" }, "ANC check-ups · கர்ப்ப பரிசோதனைகள்"),
      h("div", { class: "plan-days" }, plan.map((v) => h("span", { class: `chip ${v.status}` }, `ANC ${v.day} · ${fmtDate(v.date)}–${fmtDate(v.due_by)}`))),
      act ? h("p", {}, h("strong", {}, `ANC ${act.day} is ${act.status === "due" ? "due now" : "overdue"}.`), " You can start it right after saving.") : null,
    );
  };
  const refresh = () => {
    const { errors } = check();
    root.querySelectorAll("[data-err]").forEach((el) => (el.textContent = tried ? errors[el.dataset.err] ?? "" : ""));
    root.querySelector(".plan-preview")?.replaceWith(planPreview());
  };

  const fieldFor = (f) => {
    if (f.hideIf && Object.entries(f.hideIf).every(([k, v]) => values[k] === v)) return null;
    if (f.computed) return null; // EDD: shown in the plan box, worked out from the LMP
    if (f.kind === "choice") {
      return h(
        "div",
        { class: fieldClass(f.key), "data-key": f.key },
        label(f.ta, f.en, f.required),
        h(
          "div",
          { class: `choices c${f.options.length}`, role: "group" },
          f.options.map((o) =>
            h(
              "button",
              {
                type: "button",
                class: `choice ${values[f.key] === o.value ? "on" : ""}`,
                "aria-pressed": values[f.key] === o.value ? "true" : "false",
                disabled: locked(f.key),
                onclick: () => {
                  values[f.key] = values[f.key] === o.value ? null : o.value;
                  delete status[f.key];
                  draw();
                },
              },
              h("span", { class: "ta" }, o.ta),
              h("span", { class: "en" }, o.en),
            ),
          ),
        ),
        voiceNote(f.key),
        errLine(f.key),
      );
    }
    const HINT = { mother_name: "Made-up names only (demo)", rch_id: "Synthetic only (demo)", age_years: "24" };
    return h(
      "div",
      { class: fieldClass(f.key), "data-key": f.key },
      label(f.ta, f.en, f.required),
      h("input", {
        type: f.kind === "date" ? "date" : "text",
        inputmode: f.kind === "number" ? "numeric" : undefined,
        placeholder: HINT[f.key],
        value: values[f.key] ?? "",
        maxlength: f.kind === "text" ? 60 : null,
        max: f.kind === "date" ? today : null,
        disabled: locked(f.key),
        "aria-label": f.en,
        oninput: (e) => {
          values[f.key] = e.target.value;
          delete status[f.key];
          refresh();
        },
      }),
      voiceNote(f.key),
      errLine(f.key),
    );
  };

  const save = async () => {
    tried = true;
    const { clean, errors } = check();
    if (Object.keys(errors).length) {
      refresh();
      root.querySelector(".error:not(:empty)")?.closest(".field")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const rec = cardRecord(clean, before);
    await store.put("beneficiaries", rec);
    toast(before ? "Card updated · அட்டை திருத்தப்பட்டது" : "Card saved · அட்டை சேமிக்கப்பட்டது");
    runSync();
    location.hash = `#/b/${rec.id}`;
  };

  const VOICE_FIELDS = template.card_voice?.fields ?? [];
  const speak = () =>
    openVoicePanel({
      title: "கர்ப்பிணி விவரங்களைச் சொல்லுங்கள்",
      subtitle: "Speak her details · the card fills itself; you check it",
      example: L(
        "உதாரணம்: “பெயர் மாலா, கணவர் பெயர் ரவி, ஊர் புதூர், வயசு இருபத்தி நாலு, இது ரெண்டாவது கர்ப்பம்”",
        "For example: “Her name is Mala, husband Ravi, village Pudur, age 24, second pregnancy”. Tamil works too.",
      ),
      onTranscript: async (transcript) => {
        const apply = (r, onlyEmpty) => {
          const got = [];
          for (const [k, v] of Object.entries(r.values)) {
            if (v === null || v === undefined || locked(k)) continue;
            if (onlyEmpty && values[k] !== null && values[k] !== undefined && values[k] !== "") continue;
            values[k] = k === "past_problem" ? v === "yes" || v === true : v;
            status[k] = r.needs_review.includes(k) ? "voice · check" : "voice";
            if (r.snippets[k]) snippets[k] = r.snippets[k];
            got.push(k);
          }
          return got;
        };
        const { rules, final } = extractCard(transcript, VOICE_FIELDS, today, { templateId: template.template_id });
        const first = apply(rules, false);
        draw();
        toast(first.length ? `Filled ${first.length}` : "Checking with the AI model…");
        const extra = apply(await final, true);
        if (!root.isConnected) return;
        if (extra.length) {
          draw();
          toast(`+${extra.length} from AI, please check`);
        } else if (!first.length) toast(`Nothing filled from: “${transcript}”. Type the answers instead.`);
      },
    });

  const draw = () => {
    root.replaceChildren(
      h(
        "section",
        { class: "form-section" },
        h("h2", {}, h("span", { class: "ta" }, "கர்ப்பகால அட்டை"), h("span", { class: "en" }, "Pregnancy card")),
        h(
          "button",
          { type: "button", class: "mic speak-section", onclick: speak },
          h("span", { class: "speak-dot" }, micIcon(20)),
          h("span", { class: "speak-text" }, h("span", { class: "ta" }, "விவரங்களைப் பேசுங்கள்"), h("span", { class: "en" }, "Speak her details")),
          h("span", { class: "speak-wave", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"), h("i")),
        ),
        hasVisits ? h("p", { class: "note" }, "A check-up is already saved, so the LMP date stays as it is.") : null,
        ANC_CARD.map(fieldFor),
      ),
      planPreview(),
      h(
        "div",
        { class: "save-bar" },
        h("a", { href: before ? `#/b/${before.id}` : "#/", class: "back" }, "Cancel"),
        h("button", { type: "button", onclick: save }, before ? "Save changes · சேமி" : "Save card · சேமி"),
      ),
    );
    refresh();
  };

  show(
    h("a", { href: before ? `#/b/${before.id}` : "#/", class: "back" }, before ? `← ${before.mother_name}` : "← Visits"),
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, before ? "அட்டையைத் திருத்து" : "புதிய கர்ப்பிணி"), h("span", { class: "en" }, before ? "Edit pregnancy card" : "New pregnancy")),
    h("p", { class: "muted small" }, "Open a card for every pregnant woman in your area. * = needed to plan the check-ups."),
    root,
  );
  draw();
}

// ---------- Visit form ----------

function emptyValues() {
  return Object.fromEntries(Object.keys(FIELDS).map((k) => [k, null]));
}

// ---------- official PDF ----------

/** Fill the official form for this baby (all confirmed visits, latest per day). */
async function pdfForBaby(b) {
  const visits = await store.visitsFor(b.id);
  if (!template.pdf_layout) {
    // No official blank for this form (ANC): a visit record made by the app.
    const bytes = await makeRecordPdf({ PDFLib: await loadPdfLib(), template, beneficiary: b, cardFields: ANC_CARD, visits, columns: [1, 2, 3, 4], textImage: canvasTextImage });
    return new Blob([bytes], { type: "application/pdf" });
  }
  return buildPdfForBaby(template, b, visits);
}

const pdfName = (b, day) => `${ancOn() ? "ANC" : "HBNC"}_${b.mother_name.replace(/\W+/g, "_")}_${day ? `day${day}` : "all"}_SYNTHETIC.pdf`;

/** "Open PDF" / "Download" buttons. `preset` = a Blob already made (e.g. right after saving). */
function pdfButtons(b, day, preset = null) {
  let blob = preset;
  const status = h("span", { class: "muted small" });
  const get = async () => {
    if (blob) return blob;
    status.textContent = "Preparing the official form…";
    try {
      blob = await pdfForBaby(b);
      status.textContent = "";
      return blob;
    } catch (err) {
      status.textContent = `Could not make the PDF: ${err.message}`;
      throw err;
    }
  };
  const open = h("button", { type: "button", onclick: async () => window.open(URL.createObjectURL(await get()), "_blank") }, ancOn() ? "📄 Open visit record (PDF)" : "📄 Open official form (PDF)");
  const dl = h("button", {
    type: "button",
    class: "secondary",
    onclick: async () => {
      const a = h("a", { href: URL.createObjectURL(await get()), download: pdfName(b, day) });
      document.body.append(a);
      a.click();
      a.remove();
    },
  }, "⬇ Download");
  return h("div", { class: "pdf-actions" }, open, dl, status);
}

/** Read-only view of a confirmed (locked) visit. */
function renderLockedVisit(b, day, visit) {
  const rows = template.sections.flatMap((s) =>
    s.fields
      .filter((f) => isVisible(f, visit.values) && visit.values[f.key] !== null && visit.values[f.key] !== undefined)
      .map((f) => h("div", { class: "kv" }, h("span", {}, h("span", { class: "ta" }, f.label_ta), h("span", { class: "en" }, f.label_en)), h("strong", {}, fmtAnswer(f, visit.values[f.key])))),
  );
  const matches = visit.danger_matches ?? [];
  show(
    h("a", { href: `#/b/${b.id}`, class: "back" }, `← ${b.mother_name}`),
    h("h2", { class: "screen-title" }, `${VISIT_EN(day)} visit`, " ", chip("done")),
    h("p", { class: "muted" }, `Confirmed ${new Date(visit.confirmed_at).toLocaleString("en-IN")}. A confirmed visit is locked. `, syncLine(visit.idempotency_key)),
    matches.length
      ? h("div", { class: "card danger-panel" }, h("h3", {}, "Danger signs recorded at this visit"), matches.map((m) => h("div", { class: `danger ${m.kind}` }, h("div", { class: "danger-kind" }, KIND[m.kind] ? `${KIND[m.kind].icon} ${KIND[m.kind].ta} · ${kindEn(m.kind)}` : m.kind), h("div", {}, m.text))), referralNote(visit.values))
      : null,
    h("div", { class: "card" }, rows.length ? rows : h("p", { class: "muted" }, "No values recorded.")),
    pdfButtons(b, day),
    h("button", {
      class: "secondary",
      onclick: async () => {
        await store.saveDraft(b.id, day, { ...emptyValues(), ...visit.values }, { ...visit.field_status }, { breath_counts: visit.capture?.breath_counts ?? null });
        location.hash = `#/visit/${b.id}/${day}?edit=1`;
      },
    }, "Correct this visit (saves as a new version)"),
  );
}

async function renderVisit(id, day, { edit = false } = {}) {
  const b = await store.get("beneficiaries", id);
  if (!b) return notFound();
  if (ensureFormFor(b)) return;
  const visits = await store.visitsFor(id);
  const latest = store.latestPerDay(visits);
  const draft = await store.loadDraft(id, day);
  if (latest.has(day) && !edit && !draft) return renderLockedVisit(b, day, latest.get(day));

  const today = isoDate();
  const status = visitPlan(b, [...latest.keys()].filter((d) => d !== day), today).find((v) => v.day === day)?.status;
  const previous = [...latest.values()].filter((v) => v.visit_day < day).at(-1);

  const state = {
    values: { ...emptyValues(), ...(draft?.values ?? {}) },
    fieldStatus: { ...(draft?.field_status ?? {}) },
    snippets: { ...(draft?.snippets ?? {}) },
    capture: [...(draft?.capture ?? [])], // one entry per voice capture: transcript, engine, model
    breathCounts: draft?.breath_counts ?? null, // three counts when the first count was exactly 60 (breath.js)
    // Visit context for isVisible: weeks of pregnancy on the visit date (ANC `shown_from_week`).
    get ctx() {
      return isAnc(b) && b.lmp_date ? { week: pregnancyWeek(b.lmp_date, this.values.visit_date ?? today) } : {};
    },
  };
  state.values.visit_date ??= today;
  state.values.asha_name ??= b.asha_name ?? null;
  // A still birth on the card, or a death at an earlier visit, is not asked again: the baby questions
  // start skipped and only the mother is examined. The worker can still change the answer.
  // Answers that do not go back (vaccines given, scheme registered, birth plan): from her last visit,
  // shown as "from an earlier visit" so she checks them; one tap changes them.
  for (const [k, v] of Object.entries(carriedAnswers(Object.values(FIELDS), [...latest.values()].filter((x) => x.visit_day < day)))) {
    if (state.values[k] !== null && state.values[k] !== undefined) continue;
    state.values[k] = v;
    state.fieldStatus[k] = "carried";
  }
  if (!isAnc(b)) {
    const carried = carriedDeath(b, [...latest.values()].filter((v) => v.visit_day < day));
    for (const [k, v] of Object.entries(carried ?? {})) {
      if (v === null || (state.values[k] !== null && state.values[k] !== undefined)) continue;
      state.values[k] = v;
      state.fieldStatus[k] = "carried";
    }
  }

  const sectionsEl = h("div", {});
  const progress = h("span", { class: "muted" });

  const save = () => store.saveDraft(id, day, state.values, state.fieldStatus, { snippets: state.snippets, capture: state.capture, counselling_given: [...(state.counselling ?? [])], breath_counts: state.breathCounts });

  // E7 is derived from the breath count when one was taken (app addition). Exactly 60 leaves E7
  // empty ("recount") until she counts three more times (breath.js).
  function deriveFastBreathing() {
    const r = fastBreathing(state.values.breath_count_per_min, state.breathCounts);
    if (r === undefined) return;
    state.values.sepsis_fast_breathing = r;
    state.fieldStatus.sepsis_fast_breathing = r === null ? "recount" : "derived";
  }

  // `counts`: the three counts behind an average from the breath timer; any other new count drops them.
  function onChange(key, value, { rerender = false, counts = null } = {}) {
    state.values[key] = value;
    state.fieldStatus[key] = "manual";
    delete state.snippets[key];
    if (key === "breath_count_per_min") {
      state.breathCounts = counts;
      deriveFastBreathing();
      rerender = true;
    }
    save();
    if (rerender) draw();
    else updateProgress();
  }

  /** Apply extracted values. Only non-null values are written; `onlyEmpty` keeps what is already there. */
  function applyExtraction(result, { onlyEmpty = false, keepManual = false } = {}) {
    const applied = [];
    for (const [k, v] of Object.entries(result.values)) {
      if (v === null || v === undefined || !FIELDS[k] || FIELDS[k].worker_only) continue;
      if (onlyEmpty && state.values[k] !== null && state.values[k] !== undefined) continue;
      if (keepManual && state.fieldStatus[k] === "manual") continue; // her own tap stays
      state.values[k] = v;
      state.fieldStatus[k] = result.needs_review.includes(k) ? "voice · check" : "voice";
      if (result.snippets[k]) state.snippets[k] = result.snippets[k];
      else delete state.snippets[k];
      applied.push(k);
    }
    if (applied.includes("breath_count_per_min")) {
      state.breathCounts = null;
      deriveFastBreathing();
    }
    return applied;
  }

  const YN_TA = { yes: "ஆம்", no: "இல்லை", unknown: "தெரியாது" };
  const fmtValue = (k) => {
    const v = state.values[k];
    const f = FIELDS[k];
    if (f.type === "yes_no") return L(YN_TA[v] ?? v, { yes: "Yes", no: "No", unknown: "Don't know" }[v] ?? v);
    return f.unit ? `${v} ${f.unit === "F" ? "°F" : f.unit}` : String(v);
  };

  function flash(keys) {
    requestAnimationFrame(() => {
      for (const k of keys) document.querySelector(`[data-key="${k}"]`)?.classList.add("just-filled");
    });
  }

  // ---- voice panel: speak a section or one field ----
  function openVoice({ section = null, field = null }) {
    openVoicePanel({
      title: field ? field.label_ta : section.title_ta,
      subtitle: field ? field.label_en : `${section.title_en} · say what you see and hear`,
      onTranscript: (transcript, { lang, asr }) => runExtraction(transcript, { section, field, lang, asr }),
    });
  }

  async function runExtraction(transcript, { section, field, lang, asr }) {
    const entry = { at: new Date().toISOString(), lang, asr, transcript, section: section?.id ?? null, field: field?.key ?? null };
    state.capture.push(entry);
    if (field) {
      const r = extractField(transcript, field);
      const applied = applyExtraction(r);
      entry.engine = "rules";
      save();
      draw();
      if (mode === "steps") showSteps();
      flash(applied);
      toast(applied.length ? `${L(field.label_ta, field.label_en)}: ${fmtValue(field.key)}` : `Not understood: “${transcript}”. Tap an answer instead.`);
      return;
    }
    crumb("filling section", section.id);
    const { rules, final } = extractSection(section.id, transcript, section.fields, { templateId: template.template_id });
    const first = applyExtraction(rules);
    entry.engine = "rules";
    save();
    draw();
    flash(first);
    toast(first.length ? `Filled ${first.length}: ${first.map(fmtValue).join(", ")}` : "Checking with the AI model…");
    const merged = await final;
    crumb("section filled", `${merged.engine}${merged.fallback ? ` · ${merged.fallback}` : ""}`);
    unloadFg(); // free its ~3.5 GB at once; it reloads from storage next time
    entry.engine = merged.engine;
    entry.model = merged.model ?? null;
    entry.fallback = merged.fallback ?? null;
    if (merged.fg_dropped?.length) entry.fg_dropped = merged.fg_dropped; // values the guard stopped (not said)
    // LLM answers only fill what is still empty (never overwrite the worker or the rules).
    const extra = applyExtraction(merged, { onlyEmpty: true });
    save();
    if (extra.length) {
      draw();
      flash(extra);
      toast(`+${extra.length} from AI, please check: ${extra.map((k) => FIELDS[k].label_en).join(", ")}`);
    } else if (!first.length) {
      toast(`Nothing filled from: “${transcript}”. Use the answer buttons.`);
    }
  }

  // ---- whole-visit voice: one talk, every section (whole_visit.js) ----
  const voiceSections = () =>
    template.sections
      .map((s) => ({ ...s, fields: s.fields.filter((f) => !f.worker_only && !f.auto) }))
      .filter((s) => s.fields.length && s.id !== "header" && s.id !== "sign");

  function openWholeVisit() {
    openVoicePanel({
      title: "முழு வருகையையும் பேசுங்கள்",
      subtitle: "Speak the whole visit · say what you see, in any order. Pause between things; tap again to add more.",
      example: isAnc(b)
        ? "“BP 140 by 90, weight 58 kilo. Iron tablet daily சாப்பிடுறாங்க. தலைவலி இருக்கு. Delivery GH-ல.”"
        : "“குழந்தை எடை ரெண்டரை கிலோ. அம்மா ஒரு நாளைக்கு மூணு தடவை சாப்பிடுறாங்க. வலிப்பு இல்லை.”",
      onTranscript: (transcript, { lang, asr }) => runWholeVisit(transcript, { lang, asr }),
    });
  }

  async function runWholeVisit(transcript, { lang, asr }) {
    const entry = { at: new Date().toISOString(), lang, asr, transcript, section: "all", field: null, engine: "rules" };
    state.capture.push(entry);
    const sections = voiceSections();
    crumb("filling whole visit", `${transcript.length} letters`);
    const r = parseVisit(transcript, sections);
    crumb("whole visit: rules done", `${Object.keys(r.values).length} answers`);
    const first = applyExtraction(r, { keepManual: true });
    save();
    draw();
    flash(first);
    const per = (keys) => sections.map((s) => [s.id, keys.filter((k) => s.fields.some((f) => f.key === k)).length]).filter(([, n]) => n).map(([id, n]) => `${id} ${n}`).join(" · ");
    toast(first.length ? `Filled ${first.length}: ${per(first)}` : "Checking with the AI model…");
    // The AI (server online; FunctionGemma offline, pregnancy form) only reads each section's own
    // sentences and only fills what is still empty: everything it adds is marked "check this".
    const extra = [];
    for (const s of sections) {
      const text = r.textFor[s.id];
      if (!text || !s.fields.some((f) => f.type !== "text" && (state.values[f.key] === null || state.values[f.key] === undefined))) continue;
      const merged = await extractSection(s.id, text, s.fields, { templateId: template.template_id }).final;
      extra.push(...applyExtraction(merged, { onlyEmpty: true }));
      if (merged.engine !== "rules") entry.engine = merged.engine;
    }
    unloadFg(); // free the offline AI's memory once every section is done
    crumb("whole visit: done", `${entry.engine}`);
    save();
    if (extra.length) {
      draw();
      flash(extra);
      toast(`+${extra.length} from AI, please check: ${extra.map((k) => FIELDS[k].label_en).join(", ")}`);
    } else if (!first.length) {
      toast(`Nothing filled from: “${transcript}”. Speak one thing at a time, or use "Speak this section".`);
    }
  }

  const voice = { onSpeakSection: (section) => openVoice({ section }), onSpeakField: (field) => openVoice({ field }) };


  // ---- danger signs (plain code, form wording) ----
  const previousVisits = [...latest.values()].filter((v) => v.visit_day < day).sort((a, b) => a.visit_day - b.visit_day);
  const danger = () => checkDanger(template, state.values, { visitDay: day, previousVisits, week: state.ctx.week });
  const dangerEl = h("div", {});
  const updateDanger = () => dangerEl.replaceChildren(renderDangerPanel(danger(), { compact: true }));

  function updateProgress() {
    const visible = Object.values(FIELDS).filter((f) => !f.auto && isVisible(f, state.values, state.ctx));
    const filled = visible.filter((f) => state.values[f.key] !== null && state.values[f.key] !== undefined).length;
    progress.textContent = `${filled} of ${visible.length} filled`;
    updateDanger();
  }

  const extras = { onTimer: (field, rounds) => openBreathTimer(field, (n, counts) => onChange(field.key, n, { rerender: true, counts }), { rounds }) };

  function draw() {
    const y = window.scrollY;
    sectionsEl.replaceChildren(
      ...template.sections
        // A section whose questions were all skipped stays, to say why (e.g. C and E after a death).
        .filter((s) => s.fields.some((f) => !f.auto && (isVisible(f, state.values, state.ctx) || skipReason(f, state.values, state.ctx))))
        .map((s) => renderSection(s, state, onChange, { ...voice, ...extras }, FIELDS)),
    );
    updateProgress();
    window.scrollTo(0, y);
  }

  // Values that are saved: hidden fields dropped (e.g. death details when the baby is alive).
  const visibleValues = () => Object.fromEntries(Object.entries(state.values).filter(([k]) => isVisible(FIELDS[k], state.values, state.ctx)));

  // ---- review: follow-ups, danger signs, Section D, counselling, answers, confirm ----
  state.counselling = new Set(draft?.counselling_given ?? []);
  function showReview() {
    window.scrollTo(0, 0);
    const values = visibleValues();
    const errors = validateValues(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)), FIELDS);
    const result = danger();
    const empty = Object.values(FIELDS).filter((f) => !f.worker_only && !f.auto && isVisible(f, state.values, state.ctx) && state.values[f.key] === null);
    const sectionD = template.sections.find((s) => s.referral) ?? template.sections.find((s) => s.id === "D");
    const reviewChange = (k, v, o) => {
      onChange(k, v, o);
      if (o?.rerender) showReview();
    };
    const confirmBox = h("input", { type: "checkbox", id: "confirm-check" });
    placePromise ??= getPlace(); // ask for the location now, so it is ready when she taps save
    const saveBtn = h("button", { disabled: true, onclick: () => { saveBtn.disabled = true; saveBtn.textContent = "Saving…"; saveVisit(result); } }, "Confirm and save · உறுதிசெய்");
    confirmBox.addEventListener("change", () => (saveBtn.disabled = !confirmBox.checked || Object.keys(errors).length > 0));

    show(
      h("button", { class: "link back", onclick: () => backToForm() }, "← Back to the form"),
      h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "சரிபார்த்து உறுதிசெய்"), h("span", { class: "en" }, `Review · ${VISIT_EN(day)} visit · ${b.mother_name}`)),
      Object.keys(errors).length
        ? h("div", { class: "card error-card" }, h("strong", {}, "Fix before saving:"), Object.entries(errors).map(([k, e]) => h("div", {}, h("a", { href: "#", onclick: (ev) => { ev.preventDefault(); backToForm(k); } }, FIELDS[k].label_en), `: ${e}`)))
        : null,
      renderDangerPanel(result),
      h(
        "div",
        { class: "card" },
        h("h3", {}, h("span", { class: "ta" }, "ஈ. பரிந்துரை · நீங்களே முடிவு செய்யுங்கள்"), h("span", { class: "en" }, "D. Referral: you decide. The app never ticks this.")),
        renderSection(sectionD, state, reviewChange),
      ),
      empty.length
        ? h(
            "div",
            { class: "card" },
            h("h3", {}, h("span", { class: "ta" }, `இன்னும் பதில் இல்லை (${empty.length})`), h("span", { class: "en" }, "Still empty: ask now, or leave empty (saved as \"not asked\", never as \"no\").")),
            empty.map((f) => renderField(f, state, reviewChange)),
          )
        : null,
      renderCounselling(),
      renderAnswers(values),
      h(
        "div",
        { class: "card confirm-card" },
        h("label", { for: "confirm-check" }, confirmBox, " ", h("span", { class: "ta" }, "இந்த பதில்களை தாயிடம் சரிபார்த்தேன்"), h("span", { class: "en" }, "I checked these answers with the mother. A confirmed visit is locked.")),
      ),
      h("div", { class: "save-bar" }, h("span", { class: "muted" }, `${empty.length} empty · ${result.matches.filter((m) => m.kind === "refer").length} refer signs`), saveBtn),
    );
  }

  function renderCounselling() {
    const c = template.counselling;
    return h(
      "div",
      { class: "card" },
      h("h3", {}, h("span", { class: "ta" }, "ஆலோசனை"), h("span", { class: "en" }, "Counselling given")),
      c.items.map((it) => {
        const box = h("input", { type: "checkbox", checked: state.counselling.has(it.key) });
        box.addEventListener("change", () => {
          if (box.checked) state.counselling.add(it.key);
          else state.counselling.delete(it.key);
          save();
        });
        return h("label", { class: "check-row" }, box, h("span", {}, h("span", { class: "ta" }, it.label_ta), h("span", { class: "en" }, it.label_en)));
      }),
    );
  }

  function renderAnswers(values) {
    return h(
      "div",
      { class: "card" },
      h("h3", {}, h("span", { class: "ta" }, "பதில்கள்"), h("span", { class: "en" }, "Answers (tap to change)")),
      template.sections.map((s) => {
        const rows = s.fields.filter((f) => !f.auto && isVisible(f, values, state.ctx) && values[f.key] !== null && values[f.key] !== undefined);
        if (!rows.length) return null;
        return h(
          "div",
          { class: "answers" },
          h("div", { class: "muted small" }, s.title_en),
          rows.map((f) =>
            h(
              "a",
              { href: "#", class: `kv ${String(state.fieldStatus[f.key] ?? "").endsWith("check") ? "check" : ""}`, onclick: (e) => { e.preventDefault(); backToForm(f.key); } },
              h("span", {}, h("span", { class: "ta" }, f.label_ta), h("span", { class: "en" }, f.label_en)),
              h("strong", {}, fmtAnswer(f, values[f.key]), String(state.fieldStatus[f.key] ?? "").endsWith("check") ? " ⚠" : ""),
            ),
          ),
        );
      }),
    );
  }

  let placePromise = null; // proof of visit: started on the review screen

  async function saveVisit(result) {
    const values = visibleValues();
    const now = new Date().toISOString();
    const proof = { at: now, ...(await (placePromise ?? getPlace())) };
    const visit = {
      idempotency_key: crypto.randomUUID(),
      beneficiary_id: id,
      template_id: template.template_id,
      template_version: template.version,
      visit_day: day,
      visit_date: values.visit_date ?? today,
      values,
      field_status: state.fieldStatus,
      snippets: state.snippets,
      danger_matches: result.matches.map((m) => ({ id: m.id, kind: m.kind, page: m.page, text: m.text })),
      danger_not_checked: result.notChecked.map((n) => n.key),
      counselling_given: [...state.counselling],
      confirmed_at: now,
      worker_name: values.asha_name,
      capture: { source: state.capture.length ? "voice+manual" : "manual", voice: state.capture, ...(state.breathCounts ? { breath_counts: state.breathCounts } : {}) },
      corrects: latest.get(day)?.idempotency_key ?? null,
      proof,
      sync_status: "local",
    };
    await store.put("visits", visit);
    await store.clearDraft(id, day);
    // Fill the official form now and keep it on the phone (uploaded with the visit in Phase 5).
    let pdfBlob = null;
    try {
      pdfBlob = await pdfForBaby(b);
      await store.put("pdfs", { idempotency_key: visit.idempotency_key, beneficiary_id: id, visit_day: day, blob: pdfBlob, created_at: new Date().toISOString() });
    } catch (err) {
      console.warn("PDF fill failed", err);
    }
    runSync(); // upload now if online; otherwise when the phone is back online
    const next = nextVisit(b, [...latest.keys(), day], today);
    const refer = visit.danger_matches.filter((m) => m.kind === "refer");
    show(
      h("div", { class: "card saved" }, h("div", { class: "big" }, "✓"), h("h2", {}, "சேமிக்கப்பட்டது · Saved"), h("p", { class: "muted" }, `${VISIT_EN(day)} visit for ${b.mother_name} is confirmed and locked.`), proofLine(proof), syncLine(visit.idempotency_key)),
      next
        ? h("div", { class: "card next" }, h("div", { class: "muted small" }, "அடுத்த வருகை · Next visit"), h("div", { class: "big-date" }, `${VISIT_EN(next.day)} · ${fmtDate(next.date)}`))
        : h("div", { class: "card next" }, `${SERIES_EN()} complete.`),
      refer.length
        ? h("div", { class: "card danger-card" }, h("strong", {}, `${refer.length} danger sign(s) on the form say refer.`), h("div", {}, `Emergency: `, h("a", { href: `tel:${EMERGENCY}` }, EMERGENCY)), referralNote(values))
        : null,
      h("div", { class: "card" }, h("div", { class: "muted small" }, ancOn() ? "Visit record (PDF), all check-ups of this pregnancy" : "Official HBNC form, filled for all visits of this baby"), pdfButtons(b, day, pdfBlob)),
      h("p", {}, h("a", { href: "#/", class: "button" }, "← Back to visits"), " ", h("a", { href: `#/visit/${id}/${day}`, class: "muted" }, "View saved visit")),
    );
  }

  // ---- step by step: one question per screen (same answers as the full form) ----
  let mode = visitMode();
  let stepKey = null;

  function modeToggle() {
    const pick = (m) => () => {
      if (m === mode) return;
      mode = m;
      setVisitMode(m);
      if (m === "steps") showSteps();
      else backToForm(stepKey);
    };
    return h(
      "div",
      { class: "mode-toggle", role: "group", "aria-label": "How to fill the form" },
      h("button", { type: "button", class: mode === "form" ? "on" : "", "aria-pressed": String(mode === "form"), onclick: pick("form") }, L("முழு படிவம்", "Full form"), h("span", { class: "en" }, "Full form")),
      h("button", { type: "button", class: mode === "steps" ? "on" : "", "aria-pressed": String(mode === "steps"), onclick: pick("steps") }, L("ஒவ்வொரு கேள்வியாக", "Step by step"), h("span", { class: "en" }, "Step by step")),
    );
  }

  function showSteps() {
    const steps = stepFields(template, state.values, state.ctx);
    if (!steps.length) return showReview();
    const i = stepIndex(steps, state.values, stepKey);
    const f = steps[i];
    stepKey = f.key;
    const last = i === steps.length - 1;
    // Move from this question; the list is read again because answers can add or remove questions.
    const move = (delta) => {
      const now = stepFields(template, state.values, state.ctx);
      const at = now.findIndex((x) => x.key === f.key);
      const to = (at < 0 ? i : at) + delta;
      if (to >= now.length) return showReview();
      stepKey = now[Math.max(0, to)].key;
      showSteps();
      window.scrollTo(0, 0);
    };
    const alertEl = h("div", {});
    const drawAlert = () => {
      const m = stepDanger(danger(), f.key);
      alertEl.replaceChildren(...m.map((x) => h("div", { class: `step-alert ${x.kind}` }, h("strong", {}, KIND[x.kind] ? `${KIND[x.kind].icon} ${KIND[x.kind].ta} · ` : "", kindEn(x.kind)), h("div", {}, x.text))));
      return m;
    };
    const stepChange = (k, v, o) => {
      onChange(k, v, { counts: o?.counts ?? null });
      const m = drawAlert();
      next.textContent = state.values[f.key] == null ? (last ? "Review →" : "Skip →") : last ? "Review →" : "Next →";
      if (o?.rerender) {
        // Tap answers: show the choice, then move on by itself unless it raised a danger sign.
        showSteps();
        if (autoAdvance(f, v, m) && !last) setTimeout(() => stepKey === f.key && move(1), 450);
      }
    };
    const answer = renderField(f, state, stepChange, { onTimer: (field, rounds) => openBreathTimer(field, (n, counts) => { stepChange(field.key, n, { rerender: true, counts }); }, { rounds }) });
    const next = h("button", { type: "button", class: "step-next", onclick: () => move(1) }, state.values[f.key] == null ? (last ? "Review →" : "Skip →") : last ? "Review →" : "Next →");
    const speakable = ["yes_no", "integer", "number", "text"].includes(f.type);
    show(
      h("a", { href: `#/b/${b.id}`, class: "back" }, `← ${b.mother_name}`),
      modeToggle(),
      h(
        "div",
        { class: "card step-card" },
        h("div", { class: "step-top" }, h("span", {}, `${b.mother_name} · ${VISIT_EN(day)}`), h("span", {}, `${L("கேள்வி", "Question")} ${i + 1} / ${steps.length}`)),
        h("div", { class: "step-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(steps.length), "aria-valuenow": String(i + 1) }, h("i", { style: `width:${Math.round(((i + 1) / steps.length) * 100)}%` })),
        h("div", { class: "muted small" }, L(f.section_ta, f.section_en), currentLang() === "en" ? "" : ` · ${f.section_en}`),
        h("h2", { class: "step-q" }, h("span", { class: "ta" }, f.label_ta), h("span", { class: "en" }, f.label_en, f.unit ? ` (${f.unit === "F" ? "°F" : f.unit})` : "")),
        h(
          "div",
          { class: "step-tools" },
          h("button", { type: "button", class: "step-listen", onclick: () => listen(f) }, "🔊 ", L("கேள்", "Listen"), h("span", { class: "en" }, "Listen")),
          speakable ? h("button", { type: "button", class: "step-speak", onclick: () => openVoice({ field: f }) }, micIcon(18), " ", L("பேசு", "Speak"), h("span", { class: "en" }, "Speak")) : null,
        ),
        answer,
        alertEl,
      ),
      h("div", { class: "step-nav" }, h("button", { type: "button", class: "secondary", disabled: i === 0, onclick: () => move(-1) }, "← Back"), h("button", { type: "button", class: "link", onclick: showReview }, "Review all"), next),
    );
    if (drawAlert().length) requestAnimationFrame(() => alertEl.scrollIntoView({ block: "nearest" })); // keep the danger sign in view
    if (f.type === "integer" || f.type === "number") requestAnimationFrame(() => answer.querySelector("input:not([disabled])")?.focus());
  }

  function backToForm(key) {
    if (mode === "steps" && (!key || stepFields(template, state.values, state.ctx).some((f) => f.key === key))) {
      if (key) stepKey = key;
      return showSteps();
    }
    show(...formScreen);
    draw();
    if (key) requestAnimationFrame(() => document.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: "center" }));
  }

  const formScreen = [
    h("a", { href: `#/b/${b.id}`, class: "back" }, `← ${b.mother_name}`),
    modeToggle(),
    h(
      "h2",
      { class: "screen-title" },
      h("span", { class: "ta" }, `${DAY_LABEL_TA(day)} வருகை`),
      h("span", { class: "en" }, `${VISIT_EN(day)} visit · ${b.mother_name} · ${fmtDate(state.values.visit_date)}`),
      status ? chip(status) : null,
    ),
    h(
      "button",
      { type: "button", class: "mic speak-section speak-visit", onclick: openWholeVisit },
      h("span", { class: "speak-dot" }, micIcon(22)),
      h("span", { class: "speak-text" }, h("span", { class: "ta" }, "முழு வருகையையும் பேசுங்கள்"), h("span", { class: "en" }, "Speak the whole visit · fills every section")),
      h("span", { class: "speak-wave", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"), h("i")),
    ),
    cardSummary(b, { collapsed: true }),
    previous
      ? h(
          "div",
          { class: "card muted small" },
          `Last visit: ${VISIT_EN(previous.visit_day)}`,
          previous.values.baby_weight_kg != null ? ` · weight ${previous.values.baby_weight_kg} kg` : "",
          previous.values.baby_temp_f != null ? ` · temp ${previous.values.baby_temp_f} °F` : "",
          previous.values.weight_kg != null ? ` · weight ${previous.values.weight_kg} kg` : "",
          previous.values.bp_systolic != null ? ` · BP ${previous.values.bp_systolic}/${previous.values.bp_diastolic ?? "?"}` : "",
          previous.values.hb_g_dl != null ? ` · Hb ${previous.values.hb_g_dl}` : "",
        )
      : null,
    h(
      "nav",
      { class: "section-nav" },
      template.sections.filter((s) => s.fields.some((f) => !f.auto)).map((s) => h("a", { href: `#/visit/${id}/${day}`, onclick: (e) => { e.preventDefault(); document.getElementById(`sec-${s.id}`)?.scrollIntoView(); } }, s.id === "sign" ? "Names" : s.id)),
    ),
    sectionsEl,
    dangerEl,
    h("div", { class: "save-bar" }, progress, h("button", { onclick: showReview }, "Review → · சரிபார்")),
  ];
  draw();
  if (mode === "steps") showSteps();
  else show(...formScreen);
}

// ---------- shared pieces for the visit screens ----------

// Listen: a recorded clip when there is one (assets/audio/index.json), else the phone's own voice.
let audioManifest;
async function loadAudioManifest() {
  if (audioManifest === undefined) {
    try {
      audioManifest = await (await fetch("assets/audio/index.json")).json();
    } catch {
      audioManifest = null;
    }
  }
  return audioManifest;
}

async function phoneVoices(synth) {
  let voices = synth.getVoices();
  if (voices.length) return voices;
  await new Promise((ok) => {
    synth.addEventListener?.("voiceschanged", ok, { once: true });
    setTimeout(ok, 700);
  });
  return synth.getVoices();
}

let playing = null;
async function listen(field) {
  const lang = currentLang() === "en" ? "en" : "ta";
  const synth = globalThis.speechSynthesis;
  synth?.cancel();
  playing?.pause();
  const url = audioFor(await loadAudioManifest(), template.template_id, field.key, lang);
  if (url) {
    try {
      playing = new Audio(url);
      await playing.play();
      return;
    } catch {
      /* fall back to the phone's voice */
    }
  }
  if (!synth) return toast("This phone cannot read aloud. Read the question to the mother.");
  const bcp = lang === "en" ? "en-IN" : "ta-IN";
  const voice = pickVoice(await phoneVoices(synth), bcp);
  if (!voice && lang === "ta") return toast("No Tamil voice on this phone yet. Read the question to the mother.");
  const u = new SpeechSynthesisUtterance(spokenQuestion(field, lang));
  u.lang = bcp;
  if (voice) u.voice = voice;
  u.rate = 0.9;
  synth.speak(u);
}

const YN = { yes: "ஆம் · Yes", no: "இல்லை · No", unknown: "தெரியாது · Don't know" };
function fmtAnswer(f, v) {
  if (f.type === "yes_no") return YN[v] ?? String(v);
  if (f.type === "choice") {
    const o = f.options?.find((x) => x.value === v);
    return o ? `${o.label_ta} · ${o.label_en}` : String(v);
  }
  if (v === "unknown") return YN.unknown;
  if (f.unit) return `${v} ${f.unit === "F" ? "°F" : f.unit}`;
  return String(v);
}

function referralNote(values) {
  const parts = [];
  if (values.baby_referred === "yes") parts.push("baby referral recorded");
  if (values.woman_referred === "yes") parts.push("referral recorded");
  if (values.mother_referred === "yes") parts.push("mother referral recorded");
  return h("div", { class: "muted small" }, parts.length ? `Section D: ${parts.join(", ")}.` : "Section D: no referral recorded. The decision is yours.");
}

/** How each kind of danger sign is shown (the form's own wording follows it). */
const KIND = {
  refer: { icon: "⚠", ta: "பரிந்துரை", en: "Form says refer" },
  watch: { icon: "👁", ta: "தினமும் பார்க்கவும்", en: "Form says visit every day" },
  advise: { icon: "ℹ", ta: "ஆலோசனை", en: "Form says advise" },
  record: { icon: "✎", ta: "பதிவு", en: "Form says record" },
};

/** "Form says refer" (HBNC) or the open template's own wording (ANC: "Guideline says refer"). */
const kindEn = (kind) => template?.kind_labels_en?.[kind] ?? KIND[kind]?.en ?? kind;

/** Danger signs from the form, plus questions that were not checked. */
function renderDangerPanel({ matches, notChecked }, { compact = false } = {}) {
  const refer = matches.filter((m) => m.kind === "refer").length;
  return h(
    "div",
    { class: `card danger-panel ${refer ? "has-refer" : ""} ${compact ? "compact" : ""}`, "aria-live": "polite" },
    h("h3", {}, h("span", { class: "ta" }, "அபாய அறிகுறிகள் (படிவத்தின்படி)"), h("span", { class: "en" }, `${ancOn() ? "Danger signs (guidelines)" : "Danger signs on the form"}${matches.length ? ` · ${matches.length}` : notChecked.length ? " · none found so far" : " · none found"}`)),
    matches.map((m) =>
      h(
        "div",
        { class: `danger ${m.kind}` },
        h("div", { class: "danger-kind" }, `${KIND[m.kind].icon} ${KIND[m.kind].ta} · ${kindEn(m.kind)}`),
        h("div", {}, m.text),
      ),
    ),
    refer && !compact ? h("div", { class: "emergency" }, "Emergency ambulance: ", h("a", { href: `tel:${EMERGENCY}` }, `📞 ${EMERGENCY}`), " · You decide referral in Section D.") : null,
    notChecked.length
      ? h(
          "details",
          { class: "not-checked", open: !compact },
          h("summary", {}, `Not checked (${notChecked.length}) · சரிபார்க்கப்படவில்லை`),
          h("div", { class: "muted small" }, notChecked.map((n) => `${n.label_en}${n.unknown ? " (don't know)" : ""}`).join(" · ")),
        )
      : null,
    h("div", { class: "muted small" }, ancOn() ? "Plain rules from the MCP card and the national ANC guidelines. The worker decides." : "Plain rules from the HBNC form (2014). Medicine wording is on the printed form. The worker decides."),
  );
}

// ---------- breath timer (app addition, supports E7) ----------

// rounds = 3 when the first count was exactly 60: count three times, use the rounded average.
function openBreathTimer(field, onDone, { rounds = 1 } = {}) {
  const seconds = field.timer_seconds ?? 60;
  const counts = [];
  let count = 0;
  let left = seconds;
  let timer = null;
  const roundEl = rounds > 1 ? h("div", { class: "muted" }) : null;
  const showRound = () => roundEl && (roundEl.textContent = `எண்ணிக்கை ${counts.length + 1} / ${rounds} · Count ${counts.length + 1} of ${rounds}`);
  showRound();
  const countEl = h("div", { class: "breath-count" }, "0");
  const leftEl = h("div", { class: "muted" }, `${seconds} s`);
  const tap = h("button", { class: "breath-tap", disabled: true }, "ஒவ்வொரு மூச்சுக்கும் தட்டவும் · Tap each breath");
  const start = h("button", {}, "▶ Start 1 minute");
  const cancel = h("button", { class: "link" }, "Cancel");
  const panel = h(
    "div",
    { class: "voice-panel timer-panel", role: "dialog", "aria-label": "Breath counter" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, "⏱ மூச்சு எண்ணிக்கை"), h("span", { class: "en" }, rounds > 1 ? `Exactly 60 is on the line: count ${rounds} times while the baby is calm; the average is used` : "Count breaths for 1 minute while the baby is calm")),
    roundEl,
    countEl,
    leftEl,
    tap,
    h("div", { class: "voice-actions" }, cancel, start),
  );
  const backdrop = h("div", { class: "voice-backdrop" });
  document.body.append(backdrop, panel);
  const close = () => {
    clearInterval(timer);
    panel.remove();
    backdrop.remove();
  };
  cancel.onclick = close;
  tap.onclick = () => {
    count++;
    countEl.textContent = String(count);
  };
  start.onclick = () => {
    start.hidden = true;
    tap.disabled = false;
    count = 0;
    countEl.textContent = "0";
    const t0 = Date.now();
    timer = setInterval(() => {
      left = Math.max(0, seconds - Math.floor((Date.now() - t0) / 1000));
      leftEl.textContent = `${left} s`;
      if (left === 0) {
        clearInterval(timer);
        navigator.vibrate?.([200, 100, 200]);
        tap.disabled = true;
        if (rounds > 1) {
          counts.push(count);
          if (counts.length < rounds) {
            // Next round: same panel, Start again.
            leftEl.textContent = `Count ${counts.length}: ${count} · ${counts.join(", ")}`;
            showRound();
            start.textContent = "▶ Next count";
            start.hidden = false;
            left = seconds;
            return;
          }
          const avg = averageOf(counts);
          roundEl.textContent = `${counts.join(", ")}`;
          countEl.textContent = String(avg);
          leftEl.textContent = `சராசரி · Average: ${avg} per minute · fast breathing (more than 60): ${avg > 60 ? "yes" : "no"}`;
        } else {
          leftEl.textContent = `Done: ${count} breaths per minute`;
        }
        const value = rounds > 1 ? averageOf(counts) : count;
        const use = h("button", {}, `Use ${value}`);
        use.onclick = () => {
          close();
          if (rounds > 1) onDone(value, [...counts]);
          else onDone(value);
        };
        panel.querySelector(".voice-actions").append(use);
      }
    }, 200);
  };
}

// ---------- Dev: speech test ----------

function renderDev() {
  const out = h("div", { class: "transcript" });
  const st = h("p", { class: "muted" });
  const run = (lang) => {
    if (!speechSupported()) {
      st.textContent = "Web Speech API not available in this browser. Use Chrome on Android.";
      return;
    }
    const t0 = performance.now();
    const rec = createRecognizer({
      lang,
      onText: (text, isFinal) => {
        out.textContent = text;
        if (isFinal) st.textContent = `${lang} · final after ${Math.round(performance.now() - t0)} ms`;
      },
      onError: (e) => (st.textContent = `Error: ${e}`),
    });
    st.textContent = `Listening (${lang})…`;
    rec.start();
  };
  const health = h("pre", {}, "checking…");
  fetch("/api/health", { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => (health.textContent = JSON.stringify(j, null, 2)))
    .catch(() => (health.textContent = "Server not reachable (offline?)"));
  show(
    h("a", { href: "#/", class: "back" }, "← Visits"),
    h("div", { class: "card" }, h("h2", {}, "Server"), health),
    h(
      "div",
      { class: "card" },
      h("h2", {}, "Tamil speech test · தமிழ் பேச்சு சோதனை"),
      h("p", { class: "muted" }, 'Say e.g. "எடை இரண்டரை கிலோ, வெப்பநிலை தொண்ணூற்றெட்டு புள்ளி நாலு".'),
      h("p", {}, h("button", { onclick: () => run("ta-IN") }, "🎤 Speak (ta-IN)"), " ", h("button", { class: "secondary", onclick: () => run("hi-IN") }, "hi-IN")),
      out,
      st,
    ),
  );
}

function notFound() {
  show(h("p", {}, "Not found. "), h("a", { href: "#/" }, "Back to visits"));
}

// ---------- sync status (header badge) ----------

// Only an ASHA uploads (her visits, with her login). An ANM's phone has nothing to send.
const runSync = () => (currentUser()?.role === "asha" ? syncNow({ makePdf: (b) => pdfForBaby(b) }) : Promise.resolve(null));

let SYNC_STATE = { pending: 0, rejected: 0, running: false, lastError: null };

const LAST_SENT_KEY = "asha-saathi-last-sent";
function lastSent() {
  try {
    return localStorage.getItem(LAST_SENT_KEY);
  } catch {
    return null;
  }
}

function showSyncState(state) {
  SYNC_STATE = state;
  const { pending, rejected, running } = state;
  if (state.lastSyncAt) {
    try {
      localStorage.setItem(LAST_SENT_KEY, state.lastSyncAt);
    } catch {
      /* ignore */
    }
  }
  const el = document.getElementById("sync");
  el.hidden = currentUser()?.role !== "asha";
  el.className = `sync-badge ${running ? "running" : pending ? "pending" : rejected ? "rejected" : "done"}`;
  // Plain words: has her work reached the supervisor? Tap for the details.
  el.textContent = running ? "↻ Sending…" : pending ? `📤 ${pending} waiting` : rejected ? `⚠ ${rejected} not sent` : "✓ All sent";
  el.setAttribute("aria-label", "Sending to your supervisor: tap for details");
  document.querySelectorAll("[data-sync-status]").forEach((n) => n.dispatchEvent(new CustomEvent("syncchange")));
  if (document.querySelector(".sync-sheet")) openSyncSheet(); // keep the open sheet up to date
}

/** What "sending" means, what is waiting, when it last worked, and "Send now". */
async function openSyncSheet() {
  const [bs, vs] = await Promise.all([store.getAll("beneficiaries"), store.getAll("visits")]);
  const name = (id) => bs.find((b) => b.id === id)?.mother_name ?? "—";
  const waiting = [
    ...bs.filter((b) => b.sync_status !== "synced").map((b) => ({ label: `${b.mother_name} · card (birth details)`, at: b.updated_at ?? b.created_at ?? "" })),
    ...vs.filter((v) => v.sync_status !== "synced" && v.sync_status !== "rejected").map((v) => ({ label: `${name(v.beneficiary_id)} · ${VISIT_EN(v.visit_day, v.template_id)} visit`, at: v.confirmed_at ?? "" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const refused = vs.filter((v) => v.sync_status === "rejected").map((v) => `${name(v.beneficiary_id)} · ${VISIT_EN(v.visit_day, v.template_id)} visit`);
  const online = navigator.onLine;
  const last = lastSent();
  const fmtWhen = (iso) => {
    const d = new Date(iso);
    const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    return isoDate(d) === isoDate() ? `today ${time}` : `${fmtDate(isoDate(d))} ${time}`;
  };

  document.querySelector(".sync-sheet")?.remove();
  document.querySelector(".sync-backdrop")?.remove();
  const close = () => {
    sheet.remove();
    backdrop.remove();
  };
  const backdrop = h("div", { class: "voice-backdrop sync-backdrop", onclick: close });
  const sendBtn = h(
    "button",
    { type: "button", disabled: !online || SYNC_STATE.running || !waiting.length, onclick: () => runSync() },
    SYNC_STATE.running ? "↻ Sending…" : "📤 Send now",
  );
  const sheet = h(
    "div",
    { class: "voice-panel sync-sheet", role: "dialog", "aria-label": "Sending to your supervisor" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, "மேற்பார்வையாளருக்கு அனுப்புதல்"), h("span", { class: "en" }, "Sending to your supervisor (ANM)")),
    h(
      "p",
      { class: "sync-explain" },
      h("span", { class: "ta" }, "உங்கள் வருகைகள் முதலில் இந்த போனில் சேமிக்கப்படும். இணையம் கிடைத்ததும் தானாகவே ANM-க்கு அனுப்பப்படும்."),
      h("span", { class: "en" }, "Your visits are saved on this phone first. When there is internet, they are sent to your ANM by themselves."),
    ),
    h(
      "div",
      { class: `sync-status ${waiting.length ? "waiting" : "ok"}` },
      waiting.length
        ? h("strong", {}, `📤 ${waiting.length} waiting to send`)
        : h("strong", {}, "✓ Everything is sent"),
      h("div", { class: "small" }, online ? "Internet: yes" : "No internet now · will send by itself when it comes back"),
      h("div", { class: "small muted" }, last ? `Last sent: ${fmtWhen(last)}` : "Not sent yet from this phone"),
    ),
    waiting.length ? h("ul", { class: "sync-list" }, waiting.map((w) => h("li", {}, w.label))) : null,
    refused.length
      ? h("div", { class: "sync-refused" }, h("strong", {}, `⚠ ${refused.length} not sent`), h("div", { class: "small" }, "Tell your supervisor:"), h("ul", { class: "sync-list" }, refused.map((r) => h("li", {}, r))))
      : null,
    h("div", { class: "voice-actions" }, h("button", { type: "button", class: "link", onclick: close }, "Close"), sendBtn),
  );
  document.body.append(backdrop, sheet);
}

/** A small live line: "Saved on this phone · pending sync" -> "Synced to the server ✓". */
// Proof of visit: time and place on the saved screen (and on the ANM screen, with a map link).
function proofLine(proof, { withMap = false } = {}) {
  const at = proof?.at ? new Date(proof.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;
  const map = withMap ? mapLink(proof) : null;
  return h(
    "div",
    { class: `small proof ${hasPlace(proof) ? "ok" : "no-place"}` },
    `📍 ${at ? `${at} · ` : ""}${proofText(proof)}`,
    map ? [" · ", h("a", { href: map, target: "_blank", rel: "noopener" }, "map")] : null,
  );
}

function syncLine(key, storeName = "visits") {
  const el = h("span", { class: "muted small", "data-sync-status": "1" });
  let seq = 0;
  const refresh = async () => {
    const mine = ++seq;
    const v = await store.get(storeName, key);
    if (mine !== seq) return; // a newer refresh started: never show an older state
    el.replaceChildren();
    if (!v) el.textContent = "";
    else if (v.sync_status === "synced") el.append("✓ Sent to your supervisor", ...partnerLines(v));
    else if (v.sync_status === "rejected") el.textContent = `⚠ This could not be sent. Tell your supervisor.${toolsOn() ? ` (${v.sync_error ?? ""})` : ""}`;
    else if (!navigator.onLine) el.textContent = "Saved on this phone · will send when there is internet";
    else if (SYNC_STATE.running) el.textContent = "↻ Saved on this phone · sending…";
    else el.textContent = "Saved on this phone · will send when the network works";
  };
  el.addEventListener("syncchange", refresh);
  refresh();
  return el;
}

/** What other systems answered for this visit (Visit Feed, e.g. the PHC Register). */
function partnerLines(v) {
  return Object.entries(v.partner_status ?? {}).map(([system, a]) =>
    h(
      "div",
      { class: `partner ${a.status}` },
      a.status === "accepted"
        ? `✓ ${system}: ${L("ஏற்கப்பட்டது", "accepted")}`
        : [`✗ ${system}: ${L("திருப்பி அனுப்பப்பட்டது", "sent back")} · ${a.reason ?? ""}`, h("div", { class: "small" }, L("இந்த வருகையைத் திருத்தி மீண்டும் சேமிக்கவும்", "Correct this visit and save it again"))],
    ),
  );
}

// ---------- ANM view (supervisor login) ----------

async function anmFetch(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), ...authHeaders() } });
  if (r.status === 401) throw new Error("Login expired: log out and log in again");
  if (r.status === 403) throw new Error("This screen is for supervisor (ANM) logins");
  if (!r.ok) throw new Error(`Server ${r.status}`);
  return r;
}

function renderAnmMessage(message) {
  show(
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "மேற்பார்வை"), h("span", { class: "en" }, "Supervisor (ANM)")),
    h("p", { class: "card" }, message),
    h("div", { class: "footer-actions" }, h("button", { class: "secondary", onclick: () => renderAnm() }, "↻ Try again"), accountRow()),
  );
}

async function renderAnm() {
  if (currentUser()?.role !== "anm") {
    location.hash = "#/";
    return;
  }
  if (!navigator.onLine) return renderAnmMessage("The supervisor screen needs internet: it shows the visits your ASHAs have sent.");
  let visits;
  let team = [];
  let mothers = [];
  try {
    [visits, team, mothers] = await Promise.all(["/api/visits", "/api/team", "/api/beneficiaries"].map((u) => anmFetch(u).then((r) => r.json())));
  } catch (err) {
    return renderAnmMessage(err.message);
  }
  const board = teamBoard(team, mothers, visits, isoDate());
  const totals = teamTotals(board);
  const byMother = new Map();
  for (const v of visits) {
    const k = v.beneficiary_id;
    if (!byMother.has(k)) byMother.set(k, { name: v.mother_name ?? "(unknown)", visits: [] });
    byMother.get(k).visits.push(v);
  }
  const live = visits.filter((v) => !v.superseded);
  const referOf = (v) => (v.danger_matches ?? []).filter((m) => m.kind === "refer");
  const attention = live.filter((v) => referOf(v).length && !v.verified_at);
  const toCheck = live.filter((v) => !v.verified_at).length;
  const when = (iso) => {
    const d = new Date(iso);
    return `${fmtDate(isoDate(d))}, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
  };

  // One visit: what it is, who sent it, its danger signs in the form's words, open / mark checked.
  const row = (v, { showMother = false } = {}) => {
    const refer = referOf(v);
    const status = h("span", { class: "small" });
    const checkBtn = h("button", {
      type: "button",
      class: "secondary",
      onclick: async () => {
        checkBtn.disabled = true;
        try {
          await anmFetch(`/api/visits/${v.id}/verify`, { method: "POST" });
          renderAnm();
        } catch (err) {
          status.textContent = err.message;
          checkBtn.disabled = false;
        }
      },
    }, "✓ Mark as checked");
    const pdfBtn = h("button", {
      type: "button",
      disabled: !v.has_pdf,
      onclick: async () => {
        try {
          const blob = await (await anmFetch(`/api/visits/${v.id}/pdf`)).blob();
          window.open(URL.createObjectURL(blob), "_blank");
        } catch (err) {
          status.textContent = err.message;
        }
      },
    }, v.has_pdf ? "📄 Open form" : "No form");
    return h(
      "div",
      { class: `anm-visit ${v.superseded ? "superseded" : ""} ${refer.length && !v.verified_at ? "attention" : ""}` },
      h(
        "div",
        { class: "row" },
        h("strong", {}, `${showMother ? `${v.mother_name ?? "—"} · ` : ""}${VISIT_EN(v.visit_day, v.template_id)} visit · ${fmtDate(v.visit_date)}`),
        v.superseded ? h("span", { class: "chip missed" }, "Replaced by a newer entry")
        : v.verified_at ? h("span", { class: "chip done" }, "✓ Checked")
        : h("span", { class: "chip overdue" }, "To check"),
      ),
      h("div", { class: "muted small" }, `ASHA ${v.asha_name ?? v.worker_name ?? "—"} · received ${when(v.synced_at)}${v.corrects ? " · a correction" : ""}`),
      proofLine(v.proof, { withMap: true }),
      refer.length
        ? h("div", { class: "anm-refer" }, h("strong", {}, `⚠ ${v.template_id === ANC_TEMPLATE_ID ? "Guideline" : "Form"} says refer (${refer.length})`), refer.map((m) => h("div", {}, m.text)))
        : h("div", { class: "small anm-ok" }, "No refer signs on the form"),
      h("div", { class: "pdf-actions" }, pdfBtn, v.verified_at || v.superseded ? null : checkBtn, status),
    );
  };

  const stat2 = (n, ta, en, cls = "") => h("div", { class: `anm-stat ${cls}` }, h("strong", {}, String(n)), h("span", { class: "ta" }, ta), h("span", { class: "en" }, en));
  const monthName = new Date().toLocaleString("en-IN", { month: "long" });
  const chip = (n, label, cls) => (n ? h("span", { class: `chip ${cls}` }, `${n} ${label}`) : null);
  // One ASHA: today's work (due / overdue), open referrals, and this month's visits for her incentive.
  const ashaCard = (r) =>
    h(
      "div",
      { class: "card asha-board" },
      h("div", { class: "row" }, h("h3", {}, r.name), h("span", { class: "muted small" }, `${r.area ?? ""} · ${r.mothers} mother${r.mothers === 1 ? "" : "s"}`)),
      h("div", { class: "chips" }, chip(r.overdue, "overdue", "overdue"), chip(r.due, "due now", "due"), chip(r.referredOpen, "referral to follow up", "missed"), !r.overdue && !r.due && !r.referredOpen ? h("span", { class: "chip done" }, "Up to date") : null),
      r.todo.length
        ? h("div", { class: "small asha-todo" }, r.todo.slice(0, 4).map((t) => h("div", {}, `${t.status === "overdue" ? "Overdue" : "Due"}: ${t.mother_name} · ${VISIT_EN(t.day, t.program ?? "hbnc_home_visit")}`)), r.todo.length > 4 ? h("div", { class: "muted" }, `and ${r.todo.length - 4} more`) : null)
        : null,
      h(
        "div",
        { class: "claim small" },
        h("strong", {}, `${monthName}: ${r.verifiedThisMonth} of ${r.doneThisMonth} visits checked`),
        h("span", { class: "muted" }, r.doneThisMonth ? (r.verifiedThisMonth === r.doneThisMonth ? " · ready for her incentive slip" : " · check the rest below") : " · no visits yet"),
        r.noPlaceThisMonth ? h("div", { class: "muted" }, `${r.noPlaceThisMonth} without a saved place`) : null,
      ),
    );
  show(
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, `வணக்கம், ${currentUser().name}`), h("span", { class: "en" }, `Supervisor (ANM) · ${currentUser().area ?? ""}`)),
    h(
      "div",
      { class: "anm-stats" },
      stat2(totals.overdue, "தவறியவை", "Overdue", totals.overdue ? "warn" : ""),
      stat2(totals.due, "இன்று", "Due now", totals.due ? "amber" : ""),
      stat2(totals.referredOpen, "பரிந்துரை", "Referrals open", totals.referredOpen ? "warn" : ""),
      stat2(`${totals.verifiedThisMonth}/${totals.doneThisMonth}`, "சரிபார்த்தவை", `Checked in ${monthName}`),
    ),
    h("h3", { class: "anm-all" }, h("span", { class: "ta" }, "என் ஆஷாக்கள்"), h("span", { class: "en" }, " · Your ASHAs")),
    board.length ? h("div", { class: "asha-grid" }, board.map(ashaCard)) : h("p", { class: "card muted" }, "No ASHAs linked to your login."),
    h("p", { class: "muted small" }, `${live.length} visit${live.length === 1 ? "" : "s"} received · ${toCheck} to check. Open each form, follow up danger signs, then mark it checked.`),
    visits.length ? null : h("p", { class: "card muted" }, "No visits received yet. They appear here when an ASHA's phone sends them."),
    attention.length
      ? h("div", { class: "card anm-attention" }, h("h3", {}, h("span", { class: "ta" }, "⚠ கவனிக்க வேண்டியவை"), h("span", { class: "en" }, "Need attention: refer signs, not checked yet")), attention.map((v) => row(v, { showMother: true })))
      : null,
    visits.length ? h("h3", { class: "anm-all" }, "All visits, by mother") : null,
    [...byMother.values()].map((m) => h("div", { class: "card" }, h("h3", {}, m.name), m.visits.sort((a, b) => a.visit_day - b.visit_day || b.confirmed_at.localeCompare(a.confirmed_at)).map((v) => row(v)))),
    h(
      "div",
      { class: "footer-actions" },
      h("button", { class: "secondary", onclick: () => renderAnm() }, "↻ Refresh"),
      accountRow(),
      !toolsOn() ? null : h("button", {
        class: "link",
        onclick: async (e) => {
          const btn = e.currentTarget;
          if (btn.dataset.armed !== "1") {
            btn.dataset.armed = "1";
            btn.textContent = "Tap again to delete ALL synced demo data";
            return;
          }
          await anmFetch("/api/demo/reset", { method: "POST" });
          renderAnm();
        },
      }, "Reset server demo data"),
    ),
  );
}

// ---------- Offline voice (Whisper on the phone) ----------

// ready: model downloaded on this device; always: use it even when online (else only offline).
// english: a general model is stored too (needed for English voice when the main model is Tamil-only)
const ON_DEVICE = { ready: false, model: null, always: false, english: false };
/** Offline English voice is missing: the main model is Tamil-only and no general model is stored. */
const englishVoiceMissing = (lang) => lang === "en-IN" && Boolean(MODELS[ON_DEVICE.model]?.tamilOnly) && !ON_DEVICE.english;
const ALWAYS_KEY = "asha-saathi-voice-always";

let engineWarmed = false;
async function refreshOnDevice() {
  try {
    ON_DEVICE.always = localStorage.getItem(ALWAYS_KEY) === "1";
  } catch {
    ON_DEVICE.always = false;
  }
  ON_DEVICE.model = await chosenModel();
  ON_DEVICE.ready = await isDownloaded(ON_DEVICE.model);
  ON_DEVICE.english = Boolean(await englishModel());
  // Offline voice is set up: make sure its engine file is stored for offline (once; then from storage).
  if (ON_DEVICE.ready && navigator.onLine && !engineWarmed) {
    engineWarmed = true;
    warmOfflineFiles().then(() => crumb("voice engine stored for offline")).catch(() => {});
  }
  return ON_DEVICE;
}

async function renderVoiceSetup() {
  const dev = await deviceInfo();
  await refreshOnDevice();
  const key = ON_DEVICE.model;
  const m = MODELS[key];
  const status = h("div", { class: "muted small" });
  const bar = h("progress", { max: 100, value: 0, hidden: true });
  const result = h("pre", { hidden: true });

  const choice = h(
    "select",
    { "aria-label": "Model" },
    h("option", { value: "" }, `Automatic (${MODELS[dev.recommended].label})`),
    Object.entries(MODELS)
      .filter(([k]) => !MODELS[k].tamilOnly || dev.tamil) // where the Tamil model can be had
      .map(([k, mm]) => h("option", { value: k, selected: preferredModel() === k }, `${mm.label} · ${mm.sizeMB} MB`)),
  );
  choice.addEventListener("change", () => {
    setPreferredModel(choice.value || null);
    renderVoiceSetup();
  });

  const always = h("input", { type: "checkbox", checked: ON_DEVICE.always });
  always.addEventListener("change", () => {
    try {
      localStorage.setItem(ALWAYS_KEY, always.checked ? "1" : "0");
    } catch {
      /* ignore */
    }
    refreshOnDevice();
  });

  const download = h("button", {
    onclick: async () => {
      download.disabled = true;
      download.textContent = "⬇ Downloading…";
      bar.hidden = false;
      panel.classList.add("downloading");
      status.textContent = "Starting… keep the app open.";
      const t0 = performance.now();
      try {
        const progress = (label) => (p) => {
          if (p.status === "progress" && p.total > 5e6) {
            bar.value = p.progress ?? 0;
            status.textContent = toolsOn()
              ? `${label}${p.file?.split("/").pop()} · ${Math.round((p.loaded ?? 0) / 1e6)} / ${Math.round((p.total ?? 0) / 1e6)} MB`
              : `${Math.round(p.progress ?? 0)}% · keep the app open, do not lock the phone`;
            if ((p.progress ?? 0) >= 100 && !toolsOn()) status.textContent = "Almost ready: preparing voice on this phone… · தயாராகிறது";
          }
        };
        await loadWhisper(key, progress(""));
        // Phone GPUs can stop mid-run: keep the light CPU model too, so voice still works offline.
        if (m.device === "webgpu" && !(await isDownloaded(BACKUP))) await loadWhisper(BACKUP, progress("Backup (CPU) model: "));
        await refreshOnDevice();
        status.textContent = `✓ Ready offline (${((performance.now() - t0) / 1000).toFixed(0)} s).`;
        toast("✓ Voice without internet is ready");
        renderVoiceSetup();
      } catch (err) {
        status.textContent = `Download stopped. Check the Wi-Fi and tap Download again.${toolsOn() ? ` (${err.message})` : ""}`;
        download.disabled = false;
        download.textContent = "⬇ Download again";
        panel.classList.remove("downloading");
      }
    },
  }, `⬇ பதிவிறக்கு · Download · ${m.sizeMB + (m.device === "webgpu" ? MODELS[BACKUP].sizeMB : 0)} MB`);

  let rec = null;
  const testBtn = h("button", {
    class: "secondary",
    disabled: !ON_DEVICE.ready,
    onclick: async () => {
      if (rec) return rec.stop();
      rec = createRecorder({
        maxSeconds: 28,
        onTick: (s) => (status.textContent = `● Recording ${s} s · tap again to stop`),
        onError: (msg) => {
          status.textContent = msg;
          rec = null;
        },
        onStop: async (blob) => {
          rec = null;
          testBtn.textContent = `🎤 Try it: speak in ${LANG_NAME[voiceLang()]}`;
          status.textContent = "Writing it down on this phone…";
          try {
            const r = await transcribeOnDevice(await toMono16k(blob), { lang: voiceLang(), model: key });
            result.hidden = false;
            result.textContent = (r.text || "(nothing heard, try again)") + (toolsOn() ? `\n\n${MODELS[r.model].label} · ${r.seconds.toFixed(1)} s${r.fellBack ? " · GPU stopped, CPU model used" : ""}` : "");
            const parsed = numbersIn(r.text);
            status.textContent = toolsOn() && parsed.length ? `Numbers the form would read: ${parsed.join(", ")}` : r.text ? "✓ Voice works on this phone without internet." : "";
          } catch (err) {
            status.textContent = `Voice could not be written down. Try again.${toolsOn() ? ` (${err.message})` : ""}`;
          }
        },
      });
      testBtn.textContent = "■ Stop";
      rec.start();
    },
  }, `🎤 Try it: speak in ${LANG_NAME[voiceLang()]}`);

  const tools = toolsOn();
  const sizeMB = m.sizeMB + (m.device === "webgpu" ? MODELS[BACKUP].sizeMB : 0);
  const online = navigator.onLine;
  const onMobileData = navigator.connection?.type === "cellular";
  if (!online) {
    download.disabled = true;
    download.textContent = "⬇ Download (needs internet)";
  }
  const step = (n, done, ta, en, extra = null) =>
    h("li", { class: done ? "done" : "" }, h("span", { class: "step-n" }, done ? "✓" : n), h("span", {}, h("span", { class: "ta" }, ta), h("span", { class: "en" }, en), extra));

  // Not set up yet: why, then three steps. Ready: nothing changes for her, back to visits.
  const panel = ON_DEVICE.ready
    ? h(
        "div",
        { class: "card voice-ready" },
        h("div", { class: "voice-ready-big" }, "✓"),
        h("h3", {}, h("span", { class: "ta" }, "தயார்! இணையம் இல்லாமலும் பேசலாம்"), h("span", { class: "en" }, "Ready. Voice works on this phone even without internet.")),
        h(
          "p",
          {},
          h("span", { class: "ta" }, "இனி புதிதாக எதுவும் செய்ய வேண்டாம். வருகையில் எப்போதும் போல 🎤 பேசு அழுத்துங்கள். சிக்னல் இல்லையென்றால் போனே எழுதும் (சற்று நேரம் ஆகலாம்)."),
          h("span", { class: "en" }, "Nothing new to do. In a visit, tap 🎤 Speak as always. With no signal, the phone writes your words itself (it may take a little longer)."),
        ),
        h("a", { class: "button voice-ready-back", href: "#/" }, "← Back to visits · வருகைகள்"),
      )
    : h(
        "div",
        { class: "card voice-setup" },
        h("p", {}, h("span", { class: "ta" }, "சிக்னல் இல்லாத கிராமத்திலும் நீங்கள் பேசுவதை ஆப் எழுத, ஒரு முறை பதிவிறக்கம் தேவை."), h("span", { class: "en" }, "So the app can write down your words even in a village with no signal. One-time download.")),
        h(
          "ol",
          { class: "kb-steps setup-steps" },
          step("1", false, "Wi-Fi-உடன் இணைக்கவும்", "Connect to Wi-Fi (at the PHC or at home).",
            !online ? h("span", { class: "setup-warn" }, "No internet now.") : onMobileData ? h("span", { class: "setup-warn" }, `You are on mobile data: this uses ${sizeMB} MB of data. Wi-Fi is better.`) : null),
          step("2", false, `"பதிவிறக்கு" அழுத்தவும் (${sizeMB} MB, 2–5 நிமிடம்)`, `Tap Download (${sizeMB} MB, about 2–5 minutes).`),
          step("3", false, "\"தயார்\" என்று வரும் வரை ஆப்பைத் திறந்தே வைக்கவும்", "Keep the app open until it says Ready."),
        ),
        download,
        bar,
        status,
      );

  // Optional check, out of the way: she does not need it to work.
  const check = ON_DEVICE.ready
    ? h(
        "details",
        { class: "card voice-check" },
        h("summary", {}, "Check it works (optional) · சோதிக்க"),
        h("p", { class: "muted small" }, "Say a few words. They should appear below."),
        h("p", {}, testBtn),
        result,
      )
    : null;

  show(
    h("a", { href: "#/", class: "back" }, "← Visits"),
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "இணையம் இல்லாமல் குரல்"), h("span", { class: "en" }, "Voice without internet")),
    panel,
    englishVoiceCard(),
    check,
    await fgCard(),
    problemLog(),
    h("p", { class: "muted small" }, "What you say stays on this phone in this mode."),
    tools
      ? h(
          "div",
          { class: "card tools-card" },
          h("div", { class: "more-title" }, "Testing tools · voice details"),
          h("div", {}, dev.webgpu ? `✓ WebGPU${dev.f16 ? " with 16-bit floats" : " (no 16-bit floats)"}${dev.gpu ? ` · ${dev.gpu}` : ""}` : "No WebGPU: voice runs on the CPU"),
          h("div", { class: "muted small" }, dev.isolated ? `CPU: ${dev.cores ?? "?"} cores · multi-core voice on` : "CPU: one core only (not cross-origin isolated)"),
          dev.memoryGB ? h("div", { class: "muted small" }, `Device memory: about ${dev.memoryGB} GB`) : null,
          h("div", { class: "muted small" }, `Recommended: ${MODELS[dev.recommended].label} · in use: ${m.label}${ON_DEVICE.ready ? " (downloaded)" : ""}`),
          dev.gpuFailed
            ? h("div", { class: "small" }, "⚠ GPU stopped with the turbo model earlier. ", h("button", { class: "link", type: "button", onclick: () => { clearGpuFailure(); location.reload(); } }, "Try turbo again"))
            : null,
          h("p", {}, h("label", {}, "Model ", choice)),
          h("label", { class: "check-row" }, always, h("span", {}, "Use on-device voice even when online")),
          ON_DEVICE.ready ? null : h("p", {}, testBtn),
        )
      : null,
  );
}

/** The breadcrumb log (crumbs.js): the last steps before a crash, newest first. Steps only, never her words. */
function problemLog() {
  const list = readCrumbs();
  const lines = list.slice().reverse().map((c) => `${new Date(c.t).toLocaleTimeString("en-GB")}  ${c.step}${c.detail ? ` · ${c.detail}` : ""}${c.mem != null ? ` · ${c.mem} MB` : ""}${c.online ? "" : " · offline"}`);
  const pre = h("pre", { class: "small problem-log" }, lines.join("\n") || "Nothing yet.");
  return h(
    "details",
    { class: "card" },
    h("summary", {}, h("strong", {}, "Problem log"), " · ", h("span", { class: "muted" }, "for support")),
    h("p", { class: "muted small" }, "If the app closed or hung, the first line below is the last thing it did. Take a screenshot and send it."),
    pre,
    h("button", { class: "link", type: "button", onclick: () => { clearCrumbs(); pre.textContent = "Cleared."; } }, "Clear log"),
  );
}

/** English mode with the Tamil-only model: offer the light general model for English voice offline. */
function englishVoiceCard() {
  if (voiceLang() !== "en-IN" || !MODELS[ON_DEVICE.model]?.tamilOnly) return null;
  const size = MODELS[ENGLISH_MODEL].sizeMB;
  if (ON_DEVICE.english) return h("div", { class: "card" }, h("div", {}, "✓ English voice without internet: ready"));
  const status = h("div", { class: "muted small" });
  const bar = h("progress", { max: 100, value: 0, hidden: true });
  const btn = h("button", {
    type: "button",
    disabled: !navigator.onLine,
    onclick: async () => {
      btn.disabled = true;
      bar.hidden = false;
      status.textContent = "Downloading…";
      const seen = {};
      try {
        await loadWhisper(ENGLISH_MODEL, (p) => {
          if (p.file && p.total) seen[p.file] = [p.loaded ?? 0, p.total];
          const v = Object.values(seen);
          const done = v.reduce((a, [l]) => a + l, 0), total = v.reduce((a, [, t]) => a + t, 0);
          if (total) bar.value = Math.round((100 * done) / total);
        });
        await refreshOnDevice();
        toast("English voice ready offline");
        route();
      } catch (err) {
        btn.disabled = false;
        bar.hidden = true;
        status.textContent = `Download stopped. Try again on Wi-Fi.${toolsOn() ? ` (${err.message})` : ""}`;
      }
    },
  }, navigator.onLine ? `⬇ English voice without internet: download ${size} MB` : `⬇ English voice (${size} MB, needs internet)`);
  return h(
    "div",
    { class: "card" },
    h("p", {}, "The main voice model is for Tamil. To speak English without internet, download the English voice once."),
    btn,
    bar,
    status,
  );
}

// ---------- Offline AI for the pregnancy form (FunctionGemma, fg_extract.js) ----------

async function fgCard() {
  if (!(await fgAvailable())) return null; // the server has no model (e.g. the live site): no card
  if (!fgFits())
    return h(
      "details",
      { class: "card" },
      h("summary", {}, h("strong", {}, "Offline AI · pregnancy form"), " · ", h("span", { class: "muted" }, "needs 8 GB RAM")),
      h("p", { class: "muted small" }, `It needs about 3.5 GB of memory while it runs; this phone has ${navigator.deviceMemory ? `${navigator.deviceMemory} GB` : "too little"} RAM, and Chrome would close the app. Offline voice and the rules still fill the form; online, the server AI fills the gaps.`),
    );
  const ready = await fgDownloaded();
  const status = h("div", { class: "muted small" });
  const bar = h("progress", { max: 100, value: 0, hidden: true });
  const on = h("input", { type: "checkbox", checked: fgEnabled(), disabled: !ready });
  on.addEventListener("change", () => {
    setFgEnabled(on.checked);
    toast(on.checked ? "Offline AI on: pregnancy form" : "Offline AI off");
  });
  const download = h("button", {
    class: ready ? "secondary" : "",
    disabled: !navigator.onLine,
    onclick: async () => {
      download.disabled = true;
      bar.hidden = false;
      status.textContent = "Starting… keep the app open.";
      const t0 = performance.now();
      try {
        await loadFg((p) => {
          if (p.status === "progress" && p.total > 5e6) {
            bar.value = p.progress ?? 0;
            status.textContent = `${Math.round((p.loaded ?? 0) / 1e6)} / ${Math.round((p.total ?? 0) / 1e6)} MB`;
          }
        });
        status.textContent = `✓ Ready offline (${((performance.now() - t0) / 1000).toFixed(0)} s).`;
        on.disabled = false;
        if (!on.checked) on.click();
        bar.hidden = true;
      } catch (err) {
        status.textContent = `Download stopped. Tap again.${toolsOn() ? ` (${err.message})` : ""}`;
        download.disabled = false;
      }
    },
  }, ready ? "Load again" : `⬇ Download · ${FG_MODEL.sizeMB} MB`);

  // Try it: type a sentence (English or Tamil), see what she would get: the rules first, then what the AI adds.
  const input = h("textarea", { rows: 2, placeholder: "e.g. She has no fever, she fainted twice · காய்ச்சல் இல்ல, வயிறு ரொம்ப வலிக்குது" });
  const out = h("pre", { hidden: true });
  const trySection = h("select", { "aria-label": "Section" }, ["A", "B", "C", "E"].map((id) => h("option", { value: id, selected: id === "B" }, id)));
  const tryBtn = h("button", {
    class: "secondary",
    onclick: async () => {
      const tpl = await (await fetch("assets/anc_home_visit.v1.json")).json();
      const sec = tpl.sections.find((s) => s.id === trySection.value);
      out.hidden = false;
      out.textContent = "Thinking on this phone…";
      try {
        const usable = sec.fields.filter((f) => !f.worker_only && !f.auto);
        const rules = parseSection(input.value, usable).values;
        const filled = (o) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k} = ${v}`);
        const r = await fgFillSection(sec.id, input.value, usable);
        const added = r ? filled(r.values).filter((x) => rules[x.split(" = ")[0]] === null) : [];
        out.textContent = [
          `Rules: ${filled(rules).join(", ") || "nothing"}`,
          r ? `AI adds (check this): ${added.join(", ") || "nothing"}` : "AI: nothing to read for this section.",
          r?.dropped.length ? `AI stopped: ${r.dropped.join(", ")}` : "",
          r ? `${r.seconds.toFixed(1)} s` : "",
        ].filter(Boolean).join("\n");
      } catch (err) {
        out.textContent = `Could not run: ${err.message}`;
      }
    },
  }, "Try");

  return h(
    "details",
    { class: "card voice-check", open: toolsOn() },
    h("summary", {}, "Offline AI for the pregnancy form (test) · AI உதவி"),
    h("p", { class: "muted small" }, "FunctionGemma 270M, fine-tuned for this form, runs on this phone, only when there is no internet. It reads her words in English or Tamil (also Kongu, Madurai and Tanglish). The rules fill the form first; the AI only fills what they missed, and you check every AI answer. Numbers said in Tamil are left to the rules."),
    h("label", { class: "check-row" }, on, h("span", {}, ready ? "Use it in pregnancy visits" : "Download first")),
    h("p", {}, download),
    bar,
    status,
    ready ? h("div", {}, h("p", { class: "muted small" }, "Try it (English or Tamil):"), input, h("p", {}, h("label", {}, "Section ", trySection), " ", tryBtn), out) : null,
  );
}

// ---------- Router ----------

async function route() {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  crumb("screen", `#/${parts.slice(0, 1).join("/")}`); // the screen only: no ids
  window.scrollTo(0, 0);
  if (!currentUser()) return renderLogin();
  try {
    if (currentUser().role === "anm") return await renderAnm(); // an ANM login opens on her screen
    if (parts[0] === "new") return await renderCardForm();
    if (parts[0] === "b" && parts[1] && parts[2] === "edit") return await renderCardForm(parts[1]);
    if (parts[0] === "b" && parts[1]) return await renderBeneficiary(parts[1]);
    if (parts[0] === "visit" && parts[1] && parts[2]) return await renderVisit(parts[1], Number(parts[2]), { edit: query.includes("edit=1") });
    if (parts[0] === "dev") return renderDev();
    if (parts[0] === "anm") return await renderAnm();
    if (parts[0] === "voice-setup") return await renderVoiceSetup();
    return await renderHome();
  } catch (err) {
    console.error(err);
    show(h("p", { class: "error" }, `Something went wrong: ${err.message}`), h("a", { href: "#/" }, "Back to visits"));
  }
}

// Header badge = the online / offline mode switch (net_mode.js). It shows where voice and form filling run now.
const NET_LABEL = {
  auto: { ta: "தானாக", en: "Auto", toast: "Auto mode", hint: "Uses the internet when there is internet; works on this phone when there is not, or when the internet is too slow." },
  online: { ta: "ஆன்லைன்", en: "Online", toast: "You're in online mode", hint: "Always uses the internet (best quality). Works on this phone only if the internet fails." },
  offline: { ta: "ஆஃப்லைன்", en: "Offline", toast: "You're in offline mode", hint: "Works on this phone only, even with internet. Sending visits to your ANM still uses internet." },
};
function showNet() {
  const el = document.getElementById("net");
  if (!el) return;
  const mode = netMode();
  const cloud = useCloud();
  const text = !navigator.onLine ? "Offline" : mode === "offline" ? "📴 Offline mode" : cloudResting() ? "Online · slow, using phone" : mode === "online" ? "Online only" : "Online";
  el.textContent = `${text} ▾`;
  el.className = cloud ? "" : "offline";
  el.title = `${NET_LABEL[mode].en} mode. Tap to change.`;
}

function openNetSheet() {
  document.querySelector(".net-sheet")?.remove();
  document.querySelector(".net-backdrop")?.remove();
  const close = () => {
    sheet.remove();
    backdrop.remove();
  };
  const backdrop = h("div", { class: "voice-backdrop net-backdrop", onclick: close });
  const current = netMode();
  const option = (mode) =>
    h(
      "button",
      {
        type: "button",
        class: `net-option${mode === current ? " on" : ""}`,
        "aria-pressed": String(mode === current),
        onclick: () => {
          setNetMode(mode);
          crumb("mode switch", mode);
          toast(NET_LABEL[mode].toast);
          close();
          if (mode === "offline") promptOfflineDownload({ force: true });
        },
      },
      h("strong", {}, `${mode === current ? "✓ " : ""}${NET_LABEL[mode].en} · ${NET_LABEL[mode].ta}`),
      h("span", { class: "small muted" }, NET_LABEL[mode].hint),
    );
  const where = !navigator.onLine
    ? "Now: no internet, so you're in offline mode. Voice and form filling work on this phone."
    : useCloud()
      ? "Now: you're online. Voice and form filling use the internet."
      : cloudResting()
        ? "Now: the internet is slow, so this phone does the work for a couple of minutes."
        : "Now: you're in offline mode. Voice and form filling work on this phone.";
  const phoneVoice = ON_DEVICE.ready
    ? null
    : h("p", { class: "small" }, "💡 Offline voice is not on this phone yet: in offline mode you speak with the keyboard mic. ", h("a", { href: "#/voice-setup", onclick: close }, "Download offline voice"), ".");
  const sheet = h(
    "div",
    { class: "voice-panel net-sheet", role: "dialog", "aria-label": "Online / Offline mode" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, "ஆன்லைன் / ஆஃப்லைன் முறை"), h("span", { class: "en" }, "Online / Offline mode")),
    h("p", { class: "small muted" }, where),
    NET_MODES.map(option),
    phoneVoice,
    h("button", { type: "button", class: "secondary", onclick: close }, "Close"),
  );
  document.body.append(backdrop, sheet);
}

// Offline mode needs the offline voice on this phone (and, in English, the English voice). When it is
// missing, say so once and take her to the Offline voice page, where the download buttons are.
let offlinePromptShown = false;
async function offlineMissing() {
  await refreshOnDevice();
  if (!ON_DEVICE.ready) return "voice";
  if (englishVoiceMissing(voiceLang())) return "english";
  return null;
}
async function promptOfflineDownload({ force = false } = {}) {
  if (!force && offlinePromptShown) return;
  if (currentUser()?.role !== "asha") return; // the download page is an ASHA's, after login
  if (location.hash.startsWith("#/voice-setup") || document.querySelector(".offline-ready-sheet")) return;
  const missing = await offlineMissing();
  if (!missing) return;
  offlinePromptShown = true;
  crumb("offline mode: download missing", missing);
  const close = () => {
    sheet.remove();
    backdrop.remove();
  };
  const backdrop = h("div", { class: "voice-backdrop offline-ready-backdrop", onclick: close });
  const what =
    missing === "voice"
      ? L("இணையம் இல்லாமல் பேச, இந்த போனில் ஆஃப்லைன் குரலை ஒரு முறை பதிவிறக்கம் செய்யுங்கள்.", "To speak without internet, download the offline voice to this phone once.")
      : L("இணையம் இல்லாமல் ஆங்கிலத்தில் பேச, ஆங்கிலக் குரலை (80 MB) பதிவிறக்கம் செய்யுங்கள்.", "To speak English without internet, download the English voice (80 MB) once.");
  const sheet = h(
    "div",
    { class: "voice-panel offline-ready-sheet", role: "dialog", "aria-label": "You're in offline mode" },
    h("div", { class: "voice-title" }, h("span", { class: "ta" }, "நீங்கள் ஆஃப்லைன் முறையில் உள்ளீர்கள்"), h("span", { class: "en" }, "📴 You're in offline mode")),
    h("p", {}, what),
    h("p", { class: "small muted" }, navigator.onLine
      ? L("Wi-Fi இருக்கும்போது பதிவிறக்குவது நல்லது. அதுவரை விசைப்பலகை மைக்கில் பேசலாம் அல்லது தட்டச்சு செய்யலாம்.", "Wi-Fi is best for the download. Until then you can speak with the keyboard mic or type.")
      : L("இப்போது இணையம் இல்லை: Wi-Fi கிடைத்ததும் இந்தப் பக்கத்தில் பதிவிறக்கவும். அதுவரை விசைப்பலகை மைக்கில் பேசலாம்.", "No internet now: open this page and download when there is Wi-Fi. Until then you can speak with the keyboard mic or type.")),
    h("div", { class: "footer-actions" },
      h("button", { type: "button", class: "secondary", onclick: close }, L("பிறகு", "Later")),
      h("button", { type: "button", onclick: () => { close(); location.hash = "#/voice-setup"; } }, L("⬇ பதிவிறக்கப் பக்கம்", "⬇ Go to download"))),
  );
  document.body.append(backdrop, sheet);
}

async function main() {
  startCrumbs(APP_VERSION);
  applyLang(); // before the first screen, so English mode never flashes Tamil
  addEventListener("online", showNet);
  addEventListener("online", cloudRecovered); // the network is back: try the server again at once
  addEventListener("online", reloadServerConfig);
  onNetModeChange(showNet);
  setInterval(showNet, 30000); // Auto's short rest on the phone ends by itself
  document.getElementById("net")?.addEventListener("click", () => openNetSheet());
  reloadServerConfig();
  addEventListener("offline", showNet);
  addEventListener("offline", () => promptOfflineDownload()); // once a session: is offline voice on this phone?
  showNet();
  try {
    FORMS = await (await fetch("assets/forms.json")).json();
  } catch {
    /* keep the built-in default */
  }
  template = await (await fetch(activeForm()?.template ?? "assets/hbnc_home_visit.v1.json")).json();
  FIELDS = fieldsByKey(template);
  setTools(toolsOn());
  const user = currentUser();
  store.useUser(user?.id); // her own records on this phone
  document.getElementById("sync").hidden = user?.role !== "asha"; // "waiting to send" is an ASHA's
  if (user?.role === "asha") {
    await seedDemoForMe();
    // Demo mothers are dated from the day they were loaded. On a later day, load them again for
    // today, but only when the phone holds nothing but demo data (never touch real work).
    if (await store.onlyDemoData()) await seedDemoForMe({ force: true });
  }
  addEventListener("hashchange", route);
  onSyncChange(showSyncState);
  document.getElementById("lang")?.addEventListener("click", () => openLangPicker());
  showLangButton();
  refreshOnDevice(); // is offline Whisper already on this phone?
  document.getElementById("sync").addEventListener("click", () => {
    if (navigator.onLine) runSync(); // try now, and show what it means
    openSyncSheet();
  });
  addEventListener("offline", () => document.querySelector(".sync-sheet") && openSyncSheet());
  addEventListener("online", () => runSync());
  // Unsynced visits live only on this phone until they upload: ask the browser never to clear them.
  navigator.storage?.persist?.().catch(() => {});
  await route();
  if (!uiLang()) openLangPicker({ firstRun: true }); // ask once; 🌐 in the header changes it later
  else if (!useCloud()) promptOfflineDownload(); // opened offline or in offline mode: is offline voice here?
  if (user?.role === "asha") runSync(); // on open: upload anything saved while offline
  // Visit Feed answers (PHC Register etc.): check every 10 s while a visit's send line is on screen.
  setInterval(() => {
    if (user?.role === "asha" && navigator.onLine && !document.hidden && document.querySelector("[data-sync-status]")) refreshPartnerStatus().catch(() => {});
  }, 10000);
  // On a flaky network the "online" event may never fire: retry every 3 minutes while anything waits.
  setInterval(() => {
    if (navigator.onLine && (SYNC_STATE.pending > 0 || SYNC_STATE.lastError)) runSync();
  }, 180000);
  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController) showUpdateBanner(); // a new version took over while this page was open
    });
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW registration failed", e));
  }
}

function showUpdateBanner() {
  if (document.querySelector(".update-banner")) return;
  const bar = h(
    "div",
    { class: "update-banner", role: "status" },
    h("span", {}, "புதிய பதிப்பு தயார் · New version ready"),
    h("button", { onclick: () => location.reload() }, "Reload"),
  );
  document.body.append(bar);
}

main();
