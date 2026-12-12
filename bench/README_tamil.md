# FunctionGemma trained on Tamil: run 2 (experiment, 11 Dec 2026)

Question: if FunctionGemma 270M is also fine-tuned on Tamil, mixed Tamil-English and dialect sentences,
can it read Whisper's Tamil text directly (no translation to English)? Not used in the app.

## What was done
- `make_train_data_ta.mjs` → `train/anc_train_ta.jsonl`: 2,195 rows, same format and prompt as the English
  ones (`anc_tools.json`). Spoken Tamil 767, mixed 659, Kongu 219, Madurai 220, Tanglish (Latin letters) 330.
  Built from phrase banks: field words × yes / no / don't know (தெரியல, ஞாபகம் இல்ல, "irukka illaya nu theriyala"),
  self-corrections (இல்ல இல்ல, தப்பா சொல்லிட்டேன், illa illa), Tamil number words (spoken, written, Tanglish),
  other sections' answers and small talk to leave empty (many with இல்ல in them), 159 empty calls.
- Hold-out: `holdout.mjs` + `check_holdout.mjs`. A clause found in any test transcript (`anc_transcripts.json`
  en/ta/mix, `dialect_transcripts.json`, `dialect_holdout.json`) is never used, and a row is dropped if it contains a
  test transcript or is ≥ 0.7 similar (character trigrams). `node bench/check_holdout.mjs` exits 1 otherwise.
  Result: 0 near copies in 3,675 rows (Tamil + English files). The closest pair is 0.59 similar.
- Training (`finetune.py`, new options `--data`, `--mix-en`, `--init-adapter`): continued from the run-1 LoRA (English)
  rather than from scratch, to save CPU time. Data: all 2,195 Tamil-side rows + 600 of the 1,480 English rows
  as replay. 1 epoch, 332 steps, same LoRA settings (r=16, lr 2e-4, accum 8). 6 h 11 min on CPU:
  the probe ran at 0.7 min per step, but the run averaged 1.1 because of other load and a laptop sleep.
  Held-out loss 0.207 → 0.051.
- Scoring: `finetune.py --eval --only all` / `--items <dialect file>` (PyTorch fp32), then `run_functiongemma.mjs
  --outputs … [--items …] [--guard]`. `--guard` = the app's `readOutput` (cue word must be said). Median 4.5 s per sentence.

## Results (correct of said values, yes/no flips, invented)

| Test set | Run 1 (English only) | Run 2 (+ Tamil), no guard | Run 2, with guard | Rules parser |
|---|---|---|---|---|
| English (50) | 89%, 1 flip, 0 inv. | 86%, 4 flips, 0 inv. | 86%, 4 flips, 0 inv. | 100% |
| Tamil (25) | 38%, 6 flips | 80%, 0 flips, 4 inv. | 75%, 0 flips, 0 inv. | 100% |
| Mixed (25) | 60%, 10 flips | 90%, 2 flips, 1 inv. | 90%, 2 flips, 0 inv. | 100% |
| Dialect lines (36: Kongu, Madurai, Tanglish) | 26%, 4 flips | 63%, 4 flips, 6 inv. | 63%, 4 flips, 0 inv. | 100% |
| Dialect hold-out (15) | 26%, 0 flips | 56%, 1 flip, 4 inv. | 56%, 1 flip, 0 inv. | 100% |

Run 1 dialect scores were measured today (not in README.md before), using the same PyTorch model as run 1.
Results: `results/run2_*.md|json`.

## What still goes wrong
- **Wrong numbers** (the worst kind: the guard cannot catch them, because the field was named): Tamil number words
  misread in 10 values. Hb "ஒன்பது புள்ளி அஞ்சு" → 11.5, "ஆறு புள்ளி அஞ்சு" → 6.1; BP "நூத்தி நாப்பது தொண்ணூறு"
  → 100/60; "நூத்தி இருபது எம்பது" → 125/85; weight 52 → 54, 55 → 58.
- "கண் மங்கலா தெரியுது" (vision is blurred, yes) → unknown, 3 times: தெரியுது read as தெரியல.
- TT "both / ரெண்டும் / rendu" → td1 (5 times, 2 in English). Tanglish negation still flips: "thanni leak aagala" → yes,
  "calcium tablet saapdala" → yes, "scheme la register pannala" → yes.
- English got a little worse (4 flips against 1): "has not gone for the check-up yet" → yes twice;
  "cannot say whether the baby is moving" → yes (as in run 1).
- The guard drops 3 correct Tamil values (fields whose Tamil words are not in the cue list).

## Recommendation
Don't use it in the app, and don't export it to the browser. Tamil is much better than run 1 (38% → 75–80%, flips 6 → 0)
but it falls short of the bar (≥ 80% with few flips once the guard is on: 75%). Dialects are at 56–63%, and wrong numbers
from Tamil number words would reach the form. The rules parser is 100% on all these sets. The current design
(rules first, then FunctionGemma on Whisper's English only) stays the safer one.
Worth trying later, with more time: more number-word rows (and pairs that differ by one number), training from
scratch on all rows for 2 epochs, and real Whisper Tamil output instead of synthetic sentences.

## In the app (12 Dec 2026, on the user's request)
Exported like run 1 (16-bit weights, 3 files under 190 MB, `frontend/models/asha/functiongemma-anc-ta-ONNX/`, not in git).
The browser build gives the same scores as PyTorch (`results/onnx_run2_*`, no guard): English 86%, Tamil 80% (0 flips),
mixed 90%, dialect lines 63%, dialect hold-out 56%; one more invented Tamil value (5 against 4), removed by the guard.
The app sends her words to it as they are (no translation) and drops numbers it reads from Tamil text (the rules read them).
