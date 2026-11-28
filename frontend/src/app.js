// Screens and navigation (hash routes):
//   #/                      visits due today + other mothers
//   #/b/<id>                mother/baby card and visit plan
//   #/visit/<id>/<day>      HBNC form for that visit day
//   #/dev                   speech test (Phase 0)
import { extractField, extractSection } from "./extract_client.js";
import { h, renderSection } from "./form_renderer.js";
import { actionableVisit, babyDay, isoDate, nextVisit, visitPlan } from "./schedule.js";
import * as store from "./store.js";
import { fieldsByKey, isVisible, validateValues } from "./validation.js";
import { createRecognizer, createRecorder, createSession, recordingSupported, speechSupported, transcribeOnServer } from "./voice.js";

const app = document.getElementById("app");
// Speech errors that mean "use the keyboard mic instead" (offline, blocked or missing service).
// Server speech-to-text settings from /api/health (null = use the phone's own speech).
let SERVER_STT = null;
async function loadServerConfig() {
  if (!navigator.onLine) return;
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    const j = await r.json();
    SERVER_STT = j.stt && j.stt.provider !== "browser" ? j.stt : null;
  } catch {
    /* offline or server down: keep the last known setting */
  }
}
const KEYBOARD_ERRORS = new Set(["network", "service-not-allowed", "language-not-supported", "unsupported", "not-allowed", "audio-capture"]);
/** Replace the screen; accepts nested arrays and skips null/false. */
const show = (...nodes) => app.replaceChildren(...nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
let template;
let FIELDS;

const DAY_LABEL_TA = (d) => `நாள் ${d}`;
const STATUS = {
  due: { ta: "இன்று", en: "Due today" },
  overdue: { ta: "தாமதம்", en: "Overdue" },
  done: { ta: "முடிந்தது", en: "Done" },
  upcoming: { ta: "வரவிருக்கிறது", en: "Upcoming" },
  missed: { ta: "தவறியது", en: "Missed" },
};
const PLACE = { home: "Home", public: "Public facility", private: "Private facility" };
const MODE = { normal: "Normal", assisted: "Assisted", c_section: "C-section" };

function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function chip(status) {
  const s = STATUS[status];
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
  const people = await store.getAll("beneficiaries");
  const rows = [];
  for (const b of people) {
    const done = await doneDays(b.id);
    rows.push({ b, act: actionableVisit(b, done, today), next: nextVisit(b, done, today), day: babyDay(b.delivery_date, today) });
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
          ? `${DAY_LABEL_TA(r.act.day)} · Day ${r.act.day} visit · baby is on day ${r.day} · ${r.b.village}`
          : r.next
            ? `Next: Day ${r.next.day} on ${fmtDate(r.next.date)} · ${r.b.village}`
            : `HBNC visits complete · ${r.b.village}`,
      ),
    );

  show(
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "இன்றைய வருகைகள்"), h("span", { class: "en" }, `Visits due today · ${fmtDate(today)}`)),
    due.length ? due.map(card) : h("p", { class: "muted" }, "No visits due today."),
    h("h2", { class: "screen-title" }, h("span", { class: "ta" }, "மற்ற தாய்மார்கள்"), h("span", { class: "en" }, "Other mothers")),
    rest.map(card),
    h(
      "div",
      { class: "footer-actions" },
      h("button", {
        class: "secondary",
        onclick: async () => {
          if (!confirm("Reset demo data? All visits on this phone will be deleted.")) return;
          await store.seedDemo({ force: true, template });
          toast("Demo data reset");
          route();
        },
      }, "Reset demo data"),
      h("a", { href: "#/dev", class: "muted" }, "Speech test"),
    ),
  );
}

// ---------- Beneficiary card + plan ----------

function cardSummary(b) {
  const item = (k, v) => h("div", {}, h("span", { class: "muted" }, k), " ", v ?? "—");
  return h(
    "div",
    { class: "card summary" },
    h("div", { class: "muted small" }, "Mother-Newborn Home Visit Card (Annexure 1a)"),
    h(
      "div",
      { class: "grid2" },
      item("Mother", b.mother_name),
      item("Father", b.father_name),
      item("Village", b.village),
      item("ASHA", b.asha_name),
      item("Delivery", `${fmtDate(b.delivery_date)} · ${PLACE[b.delivery_place] ?? "—"}`),
      item("Mode", MODE[b.delivery_mode]),
      item("Baby", b.baby_sex === "female" ? "Girl" : b.baby_sex === "male" ? "Boy" : "—"),
      item("Birth weight", b.birth_weight_g ? `${b.birth_weight_g} g` : "—"),
      item("MCTS ID", b.mcts_id),
    ),
  );
}

async function renderBeneficiary(id) {
  const b = await store.get("beneficiaries", id);
  if (!b) return notFound();
  const plan = visitPlan(b, await doneDays(id));
  show(
    h("a", { href: "#/", class: "back" }, "← Visits"),
    h("h2", { class: "screen-title" }, b.mother_name),
    cardSummary(b),
    h(
      "div",
      { class: "card" },
      h("div", { class: "muted small" }, "HBNC visits"),
      plan.map((v) =>
        h(
          "a",
          { class: "plan-row", href: v.status === "upcoming" || v.status === "missed" ? null : `#/visit/${id}/${v.day}` },
          h("span", {}, `Day ${v.day} · ${fmtDate(v.date)}`),
          chip(v.status),
        ),
      ),
    ),
  );
}

// ---------- Visit form ----------

function emptyValues() {
  return Object.fromEntries(Object.keys(FIELDS).map((k) => [k, null]));
}

/** Read-only view of a confirmed (locked) visit. */
function renderLockedVisit(b, day, visit) {
  const rows = template.sections.flatMap((s) =>
    s.fields
      .filter((f) => isVisible(f, visit.values) && visit.values[f.key] !== null && visit.values[f.key] !== undefined)
      .map((f) => h("div", { class: "kv" }, h("span", { class: "muted" }, f.label_en), h("strong", {}, String(visit.values[f.key])))),
  );
  show(
    h("a", { href: `#/b/${b.id}`, class: "back" }, `← ${b.mother_name}`),
    h("h2", { class: "screen-title" }, `Day ${day} visit`, " ", chip("done")),
    h("p", { class: "muted" }, `Confirmed ${new Date(visit.confirmed_at).toLocaleString("en-IN")}. A confirmed visit is locked.`),
    h("div", { class: "card" }, rows.length ? rows : h("p", { class: "muted" }, "No values recorded.")),
    h("button", {
      class: "secondary",
      onclick: async () => {
        await store.saveDraft(b.id, day, { ...emptyValues(), ...visit.values }, { ...visit.field_status });
        location.hash = `#/visit/${b.id}/${day}?edit=1`;
      },
    }, "Correct this visit (saves as a new version)"),
  );
}

async function renderVisit(id, day, { edit = false } = {}) {
  const b = await store.get("beneficiaries", id);
  if (!b) return notFound();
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
  };
  state.values.visit_date ??= today;
  state.values.asha_name ??= b.asha_name ?? null;

  const sectionsEl = h("div", {});
  const progress = h("span", { class: "muted" });

  const save = () => store.saveDraft(id, day, state.values, state.fieldStatus, { snippets: state.snippets, capture: state.capture });

  // E7 is derived from the breath count when one was taken (app addition).
  function deriveFastBreathing() {
    const v = state.values.breath_count_per_min;
    if (typeof v !== "number") return;
    state.values.sepsis_fast_breathing = v > 60 ? "yes" : "no";
    state.fieldStatus.sepsis_fast_breathing = "derived";
  }

  function onChange(key, value, { rerender = false } = {}) {
    state.values[key] = value;
    state.fieldStatus[key] = "manual";
    delete state.snippets[key];
    if (key === "breath_count_per_min") {
      deriveFastBreathing();
      rerender = true;
    }
    save();
    if (rerender) draw();
    else updateProgress();
  }

  /** Apply extracted values. Only non-null values are written; `onlyEmpty` keeps what is already there. */
  function applyExtraction(result, { onlyEmpty = false } = {}) {
    const applied = [];
    for (const [k, v] of Object.entries(result.values)) {
      if (v === null || v === undefined || !FIELDS[k] || FIELDS[k].worker_only) continue;
      if (onlyEmpty && state.values[k] !== null && state.values[k] !== undefined) continue;
      state.values[k] = v;
      state.fieldStatus[k] = result.needs_review.includes(k) ? "voice · check" : "voice";
      if (result.snippets[k]) state.snippets[k] = result.snippets[k];
      else delete state.snippets[k];
      applied.push(k);
    }
    if (applied.includes("breath_count_per_min")) deriveFastBreathing();
    return applied;
  }

  const YN_TA = { yes: "ஆம்", no: "இல்லை", unknown: "தெரியாது" };
  const fmtValue = (k) => {
    const v = state.values[k];
    const f = FIELDS[k];
    if (f.type === "yes_no") return YN_TA[v] ?? v;
    return f.unit ? `${v} ${f.unit === "F" ? "°F" : f.unit}` : String(v);
  };

  function flash(keys) {
    requestAnimationFrame(() => {
      for (const k of keys) document.querySelector(`[data-key="${k}"]`)?.classList.add("just-filled");
    });
  }

  // ---- voice panel: speak a section or one field ----
  function openVoice({ section = null, field = null }) {
    const lang = template.language?.primary ?? "ta-IN";
    const title = field ? field.label_ta : section.title_ta;
    const subtitle = field ? field.label_en : `${section.title_en} · say what you see and hear`;
    const textarea = h("textarea", { rows: 3, placeholder: "பேசுங்கள் அல்லது இங்கே தட்டச்சு செய்யுங்கள் · Speak, or type here", "aria-label": "Transcript" });
    const interimEl = h("div", { class: "interim muted" });
    const statusEl = h("div", { class: "muted small" });
    const stopBtn = h("button", { type: "button", class: "secondary" }, "■ Stop");
    const againBtn = h("button", { type: "button", class: "secondary", hidden: true }, "🎤 Speak again");
    const fillBtn = h("button", { type: "button" }, "Fill form · நிரப்பு");
    const cancelBtn = h("button", { type: "button", class: "link" }, "Cancel");
    const panel = h(
      "div",
      { class: "voice-panel", role: "dialog", "aria-label": "Voice input" },
      h("div", { class: "voice-title" }, h("span", { class: "ta" }, `🎤 ${title}`), h("span", { class: "en" }, subtitle)),
      textarea,
      interimEl,
      statusEl,
      h("div", { class: "voice-actions" }, stopBtn, againBtn, cancelBtn, fillBtn),
    );
    const backdrop = h("div", { class: "voice-backdrop" });
    document.body.append(backdrop, panel);

    let typed = false;
    textarea.addEventListener("input", () => (typed = true));

    // Engine 1: server speech-to-text (Groq Whisper now, Sarvam later): record a clip, upload, show text.
    const useServer = Boolean(SERVER_STT) && navigator.onLine && recordingSupported();
    let asr = useServer ? `${SERVER_STT.provider}:${SERVER_STT.model}` : `web-speech:${lang}`;
    const fmtSecs = (s) => `0:${String(s).padStart(2, "0")}`;
    const makeRecorder = () =>
      createRecorder({
        maxSeconds: SERVER_STT?.max_seconds ?? 28,
        onTick: (s) => {
          statusEl.className = "muted small";
          statusEl.textContent = `● Recording ${fmtSecs(s)} / ${fmtSecs(SERVER_STT?.max_seconds ?? 28)} · பேசுங்கள், முடிந்ததும் Stop`;
        },
        onError: (msg) => keyboardMode(msg),
        onStop: async (blob) => {
          panel.classList.remove("listening");
          stopBtn.hidden = true;
          statusEl.textContent = `Transcribing… (${SERVER_STT.provider})`;
          try {
            const text = await transcribeOnServer(blob);
            if (!panel.isConnected) return;
            textarea.value = [textarea.value.trim(), text].filter(Boolean).join(" ");
            againBtn.hidden = false;
            statusEl.textContent = text ? "Check the text, fix it if needed, then Fill form." : "Nothing heard. Speak again or type.";
          } catch (err) {
            if (panel.isConnected) keyboardMode(`Server speech-to-text failed (${err.message}).`);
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
        statusEl.textContent = listening ? `Listening… (${lang})` : msg;
        statusEl.className = st === "error" ? "error small" : "muted small";
        panel.classList.toggle("listening", listening);
        if (!listening) interimEl.textContent = "";
      },
    });

    // Offline (or no speech service): the phone keyboard's own mic does the speech-to-text
    // (Gboard has offline Tamil), and the rule parser fills the form on the phone.
    let kb = false;
    function keyboardMode(reason) {
      kb = true;
      stopBtn.hidden = true;
      againBtn.hidden = !navigator.onLine;
      panel.classList.remove("listening");
      panel.classList.add("keyboard");
      interimEl.textContent = "";
      statusEl.className = "keyboard-hint";
      statusEl.replaceChildren(
        h("strong", {}, navigator.onLine ? "⌨️🎤 விசைப்பலகை மைக் · Use the keyboard mic" : "⌨️🎤 இணையம் இல்லை · Offline voice"),
        h("span", {}, "Tap the 🎤 on your keyboard and speak in Tamil, then press Fill form. விசைப்பலகையில் உள்ள 🎤 ஐ அழுத்திப் பேசுங்கள்."),
        reason ? h("span", { class: "muted small" }, reason) : null,
      );
      textarea.focus();
    }
    const close = () => {
      session.abort();
      recorder?.abort();
      panel.remove();
      backdrop.remove();
    };
    stopBtn.onclick = () => (useServer ? recorder?.stop() : session.stop());
    againBtn.onclick = () => {
      typed = false;
      if (useServer) startRecording();
      else session.start();
    };
    cancelBtn.onclick = close;
    backdrop.onclick = close;
    fillBtn.onclick = () => {
      const transcript = textarea.value.trim();
      if (!transcript) {
        statusEl.textContent = "Nothing heard yet. Speak or type first.";
        return;
      }
      if (kb) asr = "keyboard";
      close();
      runExtraction(transcript, { section, field, lang, asr });
    };
    if (!navigator.onLine) keyboardMode("");
    else if (useServer) startRecording();
    else if (!speechSupported()) keyboardMode("This browser has no speech recognition.");
    else session.start();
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
      flash(applied);
      toast(applied.length ? `${field.label_ta}: ${fmtValue(field.key)}` : `Not understood: “${transcript}”. Tap an answer instead.`);
      return;
    }
    const { rules, final } = extractSection(section.id, transcript, section.fields);
    const first = applyExtraction(rules);
    entry.engine = "rules";
    save();
    draw();
    flash(first);
    toast(first.length ? `Filled ${first.length}: ${first.map(fmtValue).join(", ")}` : "Checking with the AI model…");
    const merged = await final;
    entry.engine = merged.engine;
    entry.model = merged.model ?? null;
    entry.fallback = merged.fallback ?? null;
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

  const voice = { onSpeakSection: (section) => openVoice({ section }), onSpeakField: (field) => openVoice({ field }) };


  function updateProgress() {
    const visible = Object.values(FIELDS).filter((f) => !f.auto && isVisible(f, state.values));
    const filled = visible.filter((f) => state.values[f.key] !== null && state.values[f.key] !== undefined).length;
    progress.textContent = `${filled} of ${visible.length} filled`;
  }

  function draw() {
    const y = window.scrollY;
    sectionsEl.replaceChildren(
      ...template.sections
        .filter((s) => s.fields.some((f) => !f.auto && isVisible(f, state.values)))
        .map((s) => renderSection(s, state, onChange, voice)),
    );
    updateProgress();
    window.scrollTo(0, y);
  }

  async function confirmAndSave() {
    // Drop values of fields that are hidden now (e.g. death details when baby is alive).
    const values = Object.fromEntries(Object.entries(state.values).filter(([k]) => isVisible(FIELDS[k], state.values)));
    const errors = validateValues(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)), FIELDS);
    if (Object.keys(errors).length) {
      const [k, e] = Object.entries(errors)[0];
      toast(`${FIELDS[k].label_en}: ${e}`);
      document.querySelector(`[data-key="${k}"]`)?.scrollIntoView({ block: "center" });
      return;
    }
    const empty = Object.values(FIELDS).filter((f) => !f.worker_only && isVisible(f, values) && values[f.key] === null).length;
    const msg = `Confirm and save the Day ${day} visit for ${b.mother_name}?` + (empty ? `\n\n${empty} questions are still empty (saved as "not asked").` : "") + "\n\nA confirmed visit is locked.";
    if (!confirm(msg)) return;
    const now = new Date().toISOString();
    await store.put("visits", {
      idempotency_key: crypto.randomUUID(),
      beneficiary_id: id,
      template_id: template.template_id,
      template_version: template.version,
      visit_day: day,
      visit_date: values.visit_date ?? today,
      values,
      field_status: state.fieldStatus,
      snippets: state.snippets,
      danger_matches: [], // Phase 3
      danger_not_checked: [], // Phase 3
      counselling_given: [], // Phase 3
      confirmed_at: now,
      worker_name: values.asha_name,
      capture: { source: state.capture.length ? "voice+manual" : "manual", voice: state.capture },
      corrects: latest.get(day)?.idempotency_key ?? null,
      sync_status: "local",
    });
    await store.clearDraft(id, day);
    const next = nextVisit(b, [...latest.keys(), day], today);
    toast(next ? `Saved. Next visit: Day ${next.day} on ${fmtDate(next.date)}` : "Saved. HBNC visits complete.");
    location.hash = "#/";
  }

  show(
    h("a", { href: `#/b/${b.id}`, class: "back" }, `← ${b.mother_name}`),
    h(
      "h2",
      { class: "screen-title" },
      h("span", { class: "ta" }, `${DAY_LABEL_TA(day)} வருகை`),
      h("span", { class: "en" }, `Day ${day} visit · ${b.mother_name} · ${fmtDate(state.values.visit_date)}`),
      status ? chip(status) : null,
    ),
    cardSummary(b),
    previous
      ? h(
          "div",
          { class: "card muted small" },
          `Last visit: Day ${previous.visit_day}`,
          previous.values.baby_weight_kg != null ? ` · weight ${previous.values.baby_weight_kg} kg` : "",
          previous.values.baby_temp_f != null ? ` · temp ${previous.values.baby_temp_f} °F` : "",
        )
      : null,
    h(
      "nav",
      { class: "section-nav" },
      template.sections.filter((s) => s.fields.some((f) => !f.auto)).map((s) => h("a", { href: `#/visit/${id}/${day}`, onclick: (e) => { e.preventDefault(); document.getElementById(`sec-${s.id}`)?.scrollIntoView(); } }, s.id === "sign" ? "Names" : s.id)),
    ),
    sectionsEl,
    h("div", { class: "save-bar" }, progress, h("button", { onclick: confirmAndSave }, "Confirm and save")),
  );
  draw();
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

// ---------- Router ----------

async function route() {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (parts[0] === "b" && parts[1]) return await renderBeneficiary(parts[1]);
    if (parts[0] === "visit" && parts[1] && parts[2]) return await renderVisit(parts[1], Number(parts[2]), { edit: query.includes("edit=1") });
    if (parts[0] === "dev") return renderDev();
    return await renderHome();
  } catch (err) {
    console.error(err);
    show(h("p", { class: "error" }, `Something went wrong: ${err.message}`), h("a", { href: "#/" }, "Back to visits"));
  }
}

function showNet() {
  const el = document.getElementById("net");
  el.textContent = navigator.onLine ? "Online" : "Offline";
  el.className = navigator.onLine ? "" : "offline";
}

async function main() {
  addEventListener("online", showNet);
  addEventListener("online", loadServerConfig);
  loadServerConfig();
  addEventListener("offline", showNet);
  showNet();
  template = await (await fetch("assets/hbnc_home_visit.v1.json")).json();
  FIELDS = fieldsByKey(template);
  await store.seedDemo({ template });
  addEventListener("hashchange", route);
  await route();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW registration failed", e));
}

main();
