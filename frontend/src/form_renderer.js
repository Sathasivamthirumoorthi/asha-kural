// Renders template sections as a mobile form: Tamil label first, English under it.
// Manual entry for every field type. Voice (Phase 2) writes into the same state.
//
// state = { values: {key: value|null|"unknown"}, fieldStatus: {key: "manual"|"voice"|"derived"|...} }
import { isVisible, validateValue } from "./validation.js";

/** Tiny element helper. Children may be strings (set as text, never HTML). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const YES_NO_OPTIONS = [
  { value: "yes", ta: "ஆம்", en: "Yes" },
  { value: "no", ta: "இல்லை", en: "No" },
  { value: "unknown", ta: "தெரியாது", en: "Don't know" },
];

const canSpeak = (field) => !field.worker_only && ["yes_no", "integer", "number", "text"].includes(field.type);

function label(field, voice) {
  return h(
    "div",
    { class: "label" },
    voice?.onSpeakField && canSpeak(field)
      ? h("button", { type: "button", class: "mic small", title: "Speak this answer", "aria-label": `Speak: ${field.label_en}`, onclick: () => voice.onSpeakField(field) }, "🎤")
      : null,
    h("span", { class: "ta" }, field.label_ta),
    h("span", { class: "en" }, field.label_en, field.unit ? ` (${field.unit === "F" ? "°F" : field.unit})` : ""),
    field.worker_only ? h("span", { class: "tag" }, "worker only") : null,
    field.app_addition ? h("span", { class: "tag" }, "app addition") : null,
  );
}

function yesNoControl(field, state, onChange) {
  const current = state.values[field.key];
  return h(
    "div",
    { class: "choices", role: "group" },
    YES_NO_OPTIONS.map((o) =>
      h(
        "button",
        {
          type: "button",
          class: `choice ${current === o.value ? "on" : ""} ${o.value}`,
          "aria-pressed": current === o.value ? "true" : "false",
          // Tapping the selected choice again clears it back to "not said" (null).
          onclick: () => onChange(field.key, current === o.value ? null : o.value, { rerender: true }),
        },
        h("span", { class: "ta" }, o.ta),
        h("span", { class: "en" }, o.en),
      ),
    ),
  );
}

function numberControl(field, state, onChange, extras) {
  const v = state.values[field.key];
  const isUnknown = v === "unknown";
  const input = h("input", {
    type: "text",
    inputmode: field.type === "integer" ? "numeric" : "decimal",
    value: typeof v === "number" ? String(v) : "",
    placeholder: isUnknown ? "தெரியாது / Don't know" : "",
    disabled: isUnknown,
    "aria-label": field.label_en,
    oninput: (e) => {
      const raw = e.target.value.trim().replace(",", ".");
      const parsed = raw === "" ? null : Number(raw);
      const value = Number.isNaN(parsed) ? raw : parsed;
      onChange(field.key, value);
      // Update the error line in place; a re-render here would steal focus and swallow taps.
      const err = e.target.closest(".field")?.querySelector(".error");
      if (err) err.textContent = validateValue(field, value) ?? "";
    },
  });
  return h(
    "div",
    { class: "num" },
    input,
    field.unit ? h("span", { class: "unit" }, field.unit === "F" ? "°F" : field.unit) : null,
    h(
      "button",
      {
        type: "button",
        class: `choice small ${isUnknown ? "on" : ""}`,
        onclick: () => onChange(field.key, isUnknown ? null : "unknown", { rerender: true }),
      },
      "தெரியாது",
    ),
    field.timer_seconds && extras?.onTimer
      ? h("button", { type: "button", class: "choice small timer", onclick: () => extras.onTimer(field) }, "⏱ 1 min")
      : null,
  );
}

function textControl(field, state, onChange) {
  const v = state.values[field.key];
  return h("input", {
    type: field.type === "date" ? "date" : "text",
    value: typeof v === "string" && v !== "unknown" ? v : "",
    maxlength: field.max_len ?? 200,
    "aria-label": field.label_en,
    oninput: (e) => onChange(field.key, e.target.value === "" ? null : e.target.value),
  });
}

export function renderField(field, state, onChange, voice) {
  const v = state.values[field.key];
  const err = validateValue(field, v);
  const control =
    field.type === "yes_no" ? yesNoControl(field, state, onChange)
    : field.type === "integer" || field.type === "number" ? numberControl(field, state, onChange, voice)
    : textControl(field, state, onChange);
  const status = state.fieldStatus[field.key] ?? "";
  const snippet = state.snippets?.[field.key];
  const fromVoice = status.startsWith("voice");
  return h(
    "div",
    { class: `field ${v === null || v === undefined ? "empty" : "filled"} ${fromVoice ? "voice" : ""} ${status.endsWith("check") ? "check" : ""}`, "data-key": field.key },
    label(field, voice),
    control,
    h("div", { class: "error", "aria-live": "polite" }, err ?? ""),
    fromVoice && v !== null
      ? h("div", { class: "status" }, status.endsWith("check") ? "🎤 check this · சரிபார்க்கவும்" : "🎤", snippet ? ` “${snippet}”` : "")
      : status === "derived" ? h("div", { class: "status" }, "from breath count") : null,
  );
}

/** voice = { onSpeakSection(section), onSpeakField(field) } or undefined. */
export function renderSection(section, state, onChange, voice) {
  const visible = section.fields.filter((f) => isVisible(f, state.values) && !f.auto);
  const filled = visible.filter((f) => state.values[f.key] !== null && state.values[f.key] !== undefined).length;
  return h(
    "section",
    { class: `form-section ${section.worker_only ? "worker-only" : ""}`, id: `sec-${section.id}` },
    h(
      "h2",
      {},
      h("span", { class: "ta" }, section.title_ta),
      h("span", { class: "en" }, `${section.title_en} · form page ${section.book_page}`),
      h("span", { class: "count" }, `${filled}/${visible.length}`),
    ),
    voice?.onSpeakSection && visible.some(canSpeak)
      ? h("button", { type: "button", class: "mic speak-section", onclick: () => voice.onSpeakSection(section) }, "🎤 இந்த பகுதியைப் பேசுங்கள் · Speak this section")
      : null,
    section.note_en ? h("p", { class: "note" }, section.note_en) : null,
    visible.map((f) => renderField(f, state, onChange, voice)),
  );
}
