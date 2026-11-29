// App language (display only). An app-level setting, stored on the phone.
//
// - "ta": Tamil with English underneath (the default, how the app was designed).
// - "en": English only. Tamil is hidden: elements with class "ta" by CSS (html[data-lang="en"]),
//   and mixed text such as "இன்று · Due today" by a DOM pass that keeps the English part.
// - Other Indian languages are listed as coming soon: each needs its labels in the form template.
//
// What the ASHA types or says (transcripts, names, notes) is never changed: textarea, input,
// pre, .transcript and [data-keep-lang] are skipped. Voice listens in the chosen language too
// (app.js voiceLang: English mode = en-IN, sent to the server and to on-device Whisper).

const KEY = "asha-saathi-lang";
const TAMIL = /[஀-௿]/;
const LATIN = /[A-Za-z]/; // English words (a number alone, as in "நாள் 7", is not English)
// Answers shown as a single Tamil word.
const WORDS = { "ஆம்": "Yes", "இல்லை": "No", "தெரியாது": "Don't know" };

export const LANGS = [
  { id: "ta", name: "தமிழ்", note: "Tamil, with English underneath", ready: true },
  { id: "en", name: "English", note: "English only", ready: true },
  { id: "hi", name: "हिन्दी", note: "Hindi", ready: false },
  { id: "te", name: "తెలుగు", note: "Telugu", ready: false },
  { id: "kn", name: "ಕನ್ನಡ", note: "Kannada", ready: false },
  { id: "mr", name: "मराठी", note: "Marathi", ready: false },
];

export function uiLang() {
  try {
    const v = localStorage.getItem(KEY);
    return LANGS.some((l) => l.id === v && l.ready) ? v : null;
  } catch {
    return null;
  }
}

export const currentLang = () => uiLang() ?? "ta";

export function setUiLang(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: this session only */
  }
  applyLang();
}

/** Pick the text for the current language: L("வணக்கம்", "Hello"). */
export const L = (ta, en) => (currentLang() === "en" ? en : ta);

/** English-only version of a UI string, or null to leave it as it is. */
export function englishOnly(text, hasEnglishTwin = false) {
  if (!TAMIL.test(text)) return null;
  const lead = text.match(/^\s*/)[0];
  const trail = text.match(/\s*$/)[0];
  const core = text.trim();
  if (WORDS[core]) return lead + WORDS[core] + trail;
  const parts = core.split(/\s+·\s+/);
  const kept = [];
  let icons = ""; // emoji from a dropped Tamil part ("🎤 இந்த பகுதியை…") move to the English part
  for (const p of parts) {
    if (!TAMIL.test(p)) kept.push(p);
    else if (LATIN.test(p)) {
      // English and Tamil in one part: drop the Tamil words, keep the rest.
      const words = p.split(/\s+/).filter((w) => !TAMIL.test(w));
      if (words.some((w) => LATIN.test(w))) kept.push(words.join(" "));
    } else icons += (p.match(/\p{Extended_Pictographic}️?/gu) ?? []).join("");
  }
  if (kept.length) {
    if (icons && !/\p{Extended_Pictographic}/u.test(kept[0])) kept[0] = `${icons} ${kept[0]}`;
    return lead + kept.join(" · ") + trail;
  }
  return hasEnglishTwin ? "" : null; // all Tamil: hide it only if English sits next to it
}

const SKIP = "textarea, input, select, pre, .transcript, [data-keep-lang], script, style";

function fixNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const el = node.parentElement;
    if (!el || el.closest(SKIP)) return;
    const twin = Boolean(el.querySelector(":scope > .en") || el.classList.contains("ta"));
    const out = englishOnly(node.data, twin);
    if (out !== null && out !== node.data) node.data = out;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.closest(SKIP.replace("textarea, input, ", ""))) return;
  for (const attr of ["placeholder", "aria-label", "title"]) {
    const v = node.getAttribute(attr);
    const out = v && englishOnly(v);
    if (out) node.setAttribute(attr, out);
  }
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) fixNode(n);
    else
      for (const attr of ["placeholder", "aria-label", "title"]) {
        const v = n.getAttribute(attr);
        const out = v && englishOnly(v);
        if (out) n.setAttribute(attr, out);
      }
  }
}

let observer = null;

/** Apply the stored language to the page and keep applying it to everything rendered later. */
export function applyLang() {
  const lang = currentLang();
  document.documentElement.dataset.lang = lang;
  document.documentElement.lang = lang;
  observer?.disconnect();
  observer = null;
  if (lang !== "en") return;
  fixNode(document.body);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") fixNode(m.target);
      else m.addedNodes.forEach(fixNode);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
