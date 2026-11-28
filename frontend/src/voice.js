// Browser Web Speech API wrapper (ta-IN by default).
// Phase 2 TODO: restart on silence, per-field vs per-section recording, error states.

const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export function speechSupported() {
  return Boolean(SR);
}

export function createRecognizer({ lang = "ta-IN", onText, onError, onEnd } = {}) {
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    let text = "";
    let isFinal = false;
    for (const r of e.results) {
      text += r[0].transcript;
      isFinal = r.isFinal;
    }
    onText?.(text, isFinal);
  };
  rec.onerror = (e) => onError?.(e.error);
  rec.onend = () => onEnd?.();
  return rec;
}
