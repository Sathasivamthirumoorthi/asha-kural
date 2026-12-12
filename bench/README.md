# FunctionGemma bench (experiment, not in the app)

Tests the proposed offline pipeline step "English text → form values" with
FunctionGemma 270M, against our rules parser, on 100 synthetic ANC transcripts.

Pipeline under test: Tamil voice → Whisper Small (translate) → **FunctionGemma 270M** → validation → ASHA confirms.
This bench covers the FunctionGemma step only (text in, values out). Whisper translate needs Tamil audio recordings, which we don't have yet.

## Files
- `make_anc_transcripts.mjs` → `anc_transcripts.json`: 100 labelled items (50 English as Whisper translate would give, 25 Tamil, 25 Tamil-English). Synthetic; **the Tamil needs a native speaker's review**.
- `run_functiongemma.mjs`: builds one function per ANC section from `frontend/assets/anc_home_visit.v1.json`, runs the model, parses `call:name{...}`, drops invalid values (`validation.js`), scores against the rules parser (`rules_parser.js`).
- `results/`: one `.md` summary and one `.json` with every output per run.

## Setup (runtime and model outside OneDrive: about 2.5 GB)
```
mkdir <RT>; cd <RT>; npm init -y; npm install @huggingface/transformers@4.3.2
# model files into <RT>/models/onnx-community/functiongemma-270m-it-ONNX/ (config, tokenizer, chat_template.jinja, onnx/model.onnx + model.onnx_data)
```
Run: `BENCH_RT=<RT> node bench/run_functiongemma.mjs [--dtype fp32|q4|q4f16] [--prompt plain|instructed] [--limit N] [--only en|ta|mix]`

## Fine-tuning (LoRA, laptop CPU)
- `anc_tools.mjs` → `anc_tools.json`: the form as functions, shared by the bench and training (identical prompts, checked).
- `make_train_data.mjs` → `train/anc_train.jsonl`: ~1,480 English rows in Whisper-translate style, worded differently from the test set; rows overlapping a test transcript are dropped.
- `finetune.py`: LoRA r=16 on all linear layers, loss on the answer only (vocabulary scores computed only there: ~40% faster). Saves a checkpoint every 20 steps and resumes from it when run again with the same `--out`. Python env: torch (CPU), transformers, peft; base model `unsloth/functiongemma-270m-it` (ungated copy, Gemma licence).
  - Train: `python bench/finetune.py --base <base dir> --out <dir> --epochs 1` (about 6 s per example on an i7-10510U: ~2.3 h for one pass)
  - Answers for the English test items: `python bench/finetune.py --eval --model <dir>/merged --outputs <file.json>`
  - Score them: `node bench/run_functiongemma.mjs --only en --outputs <file.json> --label <name>`

## Findings so far
- The published 4-bit builds (`q4`, `q4f16`) give garbage on CPU in Node, even for the model card's weather example. `fp32` (1.1 GB) works. There is no official INT8 build: we would make our own.
- Scores: see `results/`.

Scores count per field: correct, wrong value (yes/no flips counted), missed (said but left empty), invented (not said but filled; target 0, because "not asked" must never become "no").

## Results after fine-tuning (10 Dec 2026)

Run 1: LoRA r=16, 1 epoch, 176 steps, about 2 h 44 min on CPU. Held-out loss 0.034 (start 0.77).
50 English test sentences (never seen in training):

| Engine | Correct | Flips | Invented |
|---|---|---|---|
| FunctionGemma base (fp32) | 38% | 26 | 116 of 163 |
| FunctionGemma fine-tuned | 89% | 1 | 3 of 163 |
| Rules parser (after ANC fix, tuned while reading these sentences) | 100% | 0 | 0 |
| Rules parser on the 1,480 differently worded check sentences | 99% | 1 | 4 of 4,846 |

Fine-tuned misses: "cannot say whether" read as yes (5 of 6 unknown items), "both TT" read as TT1,
one correction ("sorry, she fainted twice") lost. Median 6.2 s per sentence (PyTorch CPU, fp32).

## In the browser (hybrid, offline only)

Export: the fine-tuned weights were copied into the published onnx-community graph (same architecture;
`base vs published` max diff 0.0). Node runner bug fixed: `tok(text)` added a second `<bos>`; use
`add_special_tokens: false` (the chat template already has it). Then ONNX = PyTorch on 50/50 sentences.

| Browser build | Size | Same output as fp32 (50) | Notes |
|---|---|---|---|
| ORT dynamic INT8 (MatMul + embeddings, per tensor) | 336 MB | 9 | 71% correct, 21 invented |
| ORT dynamic INT8 (MatMul, per channel) | 840 MB | 0 | garbage |
| 16-bit weights, 32-bit compute, 16-bit word table and output layer | 570 MB | **50** | used |

Chromium does not store one Cache API entry over ~200 MB (put of 300 MB fails), so the weights are split in 3
files under 190 MB (`model_quantized.onnx_data`, `_1`, `_2`; the word table is split in two and joined
by a Concat). Loads from the browser cache with the server stopped. Laptop browser (WASM, 4 threads):
load 7 s, about 10 s per section. The cue-word guard (fg_extract.js `readOutput`) removed all 3
invented values on the test set and no correct value: 89% correct, 0 invented.

Note: `results/base_fp32_instructed` (base model, 38%) was run before the `<bos>` fix, so the base model
saw two start tokens; its score may be somewhat low. The fine-tuned results are after the fix.

## Tamil and mixed Tamil-English (fine-tuned model, trained on English only)

| Input | FunctionGemma correct | Yes/no flips | Invented (after guard) | Rules parser |
|---|---|---|---|---|
| English (50) | 89% | 1 | 0 | 100% |
| Mixed Tamil-English (25) | 60% | 10 | 0 | 100% |
| Tamil (25) | 38% | 6 | 0 (11% before the guard) | 100% |

It does not understand Tamil negation (இல்ல) or "don't know" (தெரியல), and it often picks the wrong
field. So the app never gives it Tamil or mixed text (`isEnglish`): offline Whisper translates to English first.

## Dialects (rules parser)

`node bench/dialect_eval.mjs [--holdout] [--show]`. Synthetic lines written from dialect word lists
(Kongu: "-ங்க" respect endings, "இல்லீங்க", "போகலீங்க", "தெரியுமுங்க"; Madurai: "-ப்பா", "வவுத்து வலி",
"கீய்ச்சல்"-style echo words; Tanglish: Tamil in English letters, "kaichal illa", "saapdala").

| Set | Before | After |
|---|---|---|
| Kongu (20 answers) | 70%, 1 wrong | 100% |
| Madurai (14) | 64% | 100% |
| Tanglish (23) | 48%, 1 wrong | 100% |
| Held-out, written after the fixes (27) | – | 26/27 first run (0 wrong), then 27/27 |

Fixes: yes/no judged again without respect/call endings; more negative-verb endings (கசியல, -தில்ல);
the last word of a cue phrase can answer ("வயிறு வலிக்குது"); Tanglish yes/no/don't-know words and numbers
(whole words only); Tanglish field words in the template. Tanglish is not sent to the offline AI (English only).
Not real speech: Whisper may write dialect words differently.

## Offline voice: which Whisper hears Tamil best (11 Dec 2026)

Synthetic clips: 84 sentences (ANC, Kongu, Madurai, mixed Tamil-English) read by two edge-tts voices
(ta-IN Pallavi / Valluvar) = 168 clips, split by sentence into a "tune" half (cue words and parser fixes
were made only from its misses) and a held-out "test" half. Each Whisper's Tamil text goes through the
rules parser; score = fields filled right (`bench/voice_eval.mjs <clipsDir> --split test`).

| Whisper (on the device)                      | held-out fields right | wrong | notes |
|----------------------------------------------|-----------------------|-------|-------|
| small (onnx-community, q8), parser before    | 25%                   | 9     | "கைத்தல்" for காய்ச்சல், "தெளரல்" for திணறல் |
| small, parser after fold/fuzzy/flip guard    | 41%                   | 8     | |
| large-v3-turbo (q4f16, WebGPU), 20 clips     | 44% (all 20)          | 2     | 3 of 20 clips came out in Devanagari |
| **Tamil small (IIT Madras), parser after**   | **72%**               | 2     | same size and speed as small; English words in Tamil letters |

- Tamil small = `vasista22/whisper-tamil-small` (Apache-2.0; IIT Madras Speech Lab, Bhashini). Converted:
  `optimum-cli export onnx --model <dir> --task automatic-speech-recognition-with-past <out>`, then
  onnxruntime `quantize_dynamic` (QInt8, MatMul + Gather, symmetric, `EnableSubgraph: True`, else the
  merged decoder stays 775 MB). generation_config.json from onnx-community/whisper-small (same vocabulary).
  Encoder 98 MB + merged decoder 195 MB, hosted at https://huggingface.co/Sathasivam16/whisper-tamil-small-ONNX
  (a copy in `frontend/models/Sathasivam16/whisper-tamil-small-ONNX/`, not in git, is served first).
- On the same 20 clips: Tamil small 63%, turbo 44%, small 30%. So `whisper.js` recommends "tamil" on every
  device where the server has it (or the phone already stored it); English voice mode uses a general model.
- Whisper small/base `task: "translate"` gave nonsense English ("வயிறு வலி இல்ல" -> "There is no way to
  escape"), so the offline translate step for the AI is off.
