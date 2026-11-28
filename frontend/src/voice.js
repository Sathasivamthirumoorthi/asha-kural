// Browser Web Speech API wrapper (ta-IN by default).
//
// - Live text: onText(finalText, interimText) on every result.
// - Restart on silence: Chrome (esp. Android) ends a session after a pause; we start a new one until
//   stop() is called, and keep the text from earlier sessions.
// - Errors become short messages the worker can act on. Note: in Chrome the recogniser usually needs
//   internet; offline the worker types into the same box and the rule parser still works.

const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export function speechSupported() {
  return Boolean(SR);
}

const ERRORS = {
  "not-allowed": "Microphone permission denied. Allow the microphone for this site, or type instead.",
  "service-not-allowed": "Speech service not allowed on this phone. Type instead.",
  "audio-capture": "No microphone found. Type instead.",
  network: "Speech recognition needs internet on this phone. Type instead.",
  "language-not-supported": "This language is not supported by the phone's speech service.",
};

/**
 * @returns {{start(): void, stop(): void, abort(): void, text(): string}}
 * onState(state, message, errorCode): "listening" | "stopped" | "error"
 */
export function createSession({ lang = "ta-IN", onText, onState } = {}) {
  let earlier = ""; // final text from sessions that already ended
  let current = ""; // final text of the running session
  let wanted = false; // user wants to keep listening
  let emptyRestarts = 0;
  let errored = false; // an error was already reported; do not follow it with "stopped"
  let rec = null;

  const joined = () => [earlier, current].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

  function startOne() {
    rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    let heard = false;
    rec.onresult = (e) => {
      heard = true;
      let fin = "";
      let interim = "";
      // Rebuild from all results each time: Android Chrome can repeat results in continuous mode.
      for (const r of e.results) {
        if (r.isFinal) fin += ` ${r[0].transcript}`;
        else interim += ` ${r[0].transcript}`;
      }
      current = fin.trim();
      onText?.(joined(), interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // onend handles restart / stop
      wanted = false;
      errored = true;
      onState?.("error", ERRORS[e.error] ?? `Speech error: ${e.error}`, e.error);
    };
    rec.onend = () => {
      earlier = joined();
      current = "";
      emptyRestarts = heard ? 0 : emptyRestarts + 1;
      if (wanted && emptyRestarts < 3) {
        try {
          startOne();
          return;
        } catch {
          /* fall through */
        }
      }
      wanted = false;
      if (!errored) onState?.("stopped", emptyRestarts >= 3 ? "Stopped after silence." : "");
    };
    rec.start();
  }

  return {
    start() {
      if (!SR) {
        onState?.("error", "Voice input is not available in this browser. Use Chrome, or type instead.", "unsupported");
        return;
      }
      wanted = true;
      errored = false;
      emptyRestarts = 0;
      try {
        startOne();
        onState?.("listening", "");
      } catch (err) {
        wanted = false;
        onState?.("error", `Could not start the microphone: ${err.message}`);
      }
    },
    stop() {
      wanted = false;
      rec?.stop();
    },
    abort() {
      wanted = false;
      rec?.abort();
    },
    text: joined,
  };
}

/** Back-compat helper used by the Phase 0 speech test. */
export function createRecognizer({ lang = "ta-IN", onText, onError, onEnd } = {}) {
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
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
