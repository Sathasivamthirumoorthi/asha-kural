# ASHA Kural · ஆஷா குரல்

**A voice-first app for ASHA workers' newborn home visits. She speaks in Tamil or English, the app
fills the official government form, flags danger signs in the form's own words, makes the filled
official PDF, and works with no signal.**

> Build for Bharat by Scaler · voice partner Wispr Flow · theme "One idea. A voice-first India."
> **Prototype. Synthetic data only. Not medical advice: the ASHA decides every referral.**

**Live:** https://asha-saathi-1eih.onrender.com 
---

## The problem

India's ~10 lakh ASHA workers visit every newborn at home on days 1, 3, 7, 14, 21, 28 and 42
(the HBNC programme). At each visit she fills a long paper form (MoHFW Annexure 1c: about 30
questions on the mother and baby) and must spot danger signs such as low weight, fever or fast
breathing, often in villages with no mobile signal, and often while holding the baby.
Writing slows the visit, answers get skipped, and danger signs are missed or reported late.

## What ASHA Kural does

| | |
| --- | --- |
| 🎤 **Speak, don't write** | Tap "Speak this section" and talk naturally: *"குழந்தை எடை இரண்டரை கிலோ, காய்ச்சல் இல்லை"*. A live waveform shows it is listening; the words appear and the answers fill in. Tap answers or type any time. |
| 📶 **Works with no signal** | The whole app runs from the phone. Offline voice: a Tamil speech model (IIT Madras Tamil Whisper) runs on the phone after a one-time download; an optional offline AI fills gaps in the pregnancy form. Visits wait on the phone and send themselves when signal returns. |
| ⚠ **Danger signs, in the form's words** | Answers are checked against the form's own rules in plain code (not AI). A matching sign shows the official wording ("refer to SNCU…") and a 📞 108 button. The ASHA decides; the app never refers on its own. |
| 📄 **The real official form** | The filled MoHFW HBNC form (Annexure 1a card + 1b + 1c, 7 pages, Tamil printed correctly) is made on the phone, ready to show or share. |
| 👶 **New birth** | Opens the mother-and-baby card (Annexure 1a) by hand or by voice; the visit days are planned automatically. |
| 🤰 **Pregnancy check-ups (ANC)** | A second form in the same app (Home → form switcher): a pregnancy card from the LMP (due date worked out), 4 ANC check-ups by week of pregnancy, danger signs from the MCP card and national ANC guidance (bleeding, high BP, Hb below 7…), birth plan, and a visit-record PDF. There is no official printed ASHA form for this visit, so the questions are our draft for health-worker review. |
| 🧑‍⚕️ **Supervisor (ANM) view** | Synced visits per mother, danger signs highlighted, each PDF, "verified" button. Each ANM sees only her own ASHAs. |
| 🌐 **Tamil or English** | One setting (🌐) changes the screens, the forms and the language the app listens in. Other forms and languages are listed as coming soon: each form is one template file. |

## Try it in 5 minutes (judges)

1. Open the live link (or run it locally, below) in **Chrome on Android** or desktop Chrome.
2. Choose **தமிழ்** or **English**, then log in: tap the demo ASHA **Selvi** and enter PIN **1111**.
   Home shows today's visits for six synthetic mothers. (After one online login, the same person
   can log in again with no signal.)
3. Tap **Meena · Day 7 visit** → **Speak this section** → allow the microphone → speak →
   tap the red button → **Fill form**. Try: *"Baby weight 1.7 kg, temperature 98.6, no jaundice, feeding well"*.
4. See the **⚠ Form says refer** box (weight under 1.8 kg) with the 📞 108 button.
5. **Review → Confirm** → **Open official form (PDF)**: the day-7 column of the real form is filled.
6. Header badge: **✓ All sent** (or **📤 1 waiting** when offline). Tap it to see what that means.
7. **More → Log out**, then log in as the demo ANM **Jayanthi** (Selvi's supervisor) → the visit with
   its danger sign and PDF. Local Docker ANM PIN: **1234**. Live site ANM PIN: given in the submission form.
   The other ANM, **Sumathi**, sees none of Selvi's visits.
8. Second form: on Home tap the form name → **Pregnancy check-ups (ANC)**. Four synthetic pregnant
   women appear; **Saranya · ANC 3** shows last visit's low Hb; say *"முகம் வீக்கம் இருக்கு"* (swelling)
   to see a refer sign.
9. Offline: **More → Offline voice → Download** (293 MB, Wi-Fi), then turn on airplane mode
   and repeat step 3. The voice is written down on the phone. Optional on the same screen: the offline AI
   for the pregnancy form (570 MB) and, in English mode, the English voice (80 MB).

## Run it locally with Docker

Needs only [Docker Desktop](https://www.docker.com/products/docker-desktop/). No keys, no `.env`, no other setup.

```bash
git clone https://github.com/Sathasivamthirumoorthi/asha-kural.git
cd asha-kural
docker compose up --build
```

Open **http://localhost:8000** (first build: about 2 minutes). Health check: http://localhost:8000/api/health.
Demo PINs: ASHA **1111**, ANM **1234**. Stop with `Ctrl+C`; data stays in the `data` volume (`docker compose down -v` deletes it).

- **Port 8000 busy?** `APP_PORT=8080 docker compose up --build` (PowerShell: `$env:APP_PORT=8080; docker compose up --build`), then open http://localhost:8080.
- **Without keys** everything works except the online AI: answers come from the on-phone rule parser
  (100% on our 45-answer test set), and voice uses Chrome's own speech recognition or offline Whisper.
- **With the online AI (optional):** `cp .env.example .env`, put a free [Groq key](https://console.groq.com/keys)
  in `LLM_API_KEY` and `STT_API_KEY`, and run `docker compose up -d --force-recreate`.
  Then voice is transcribed by Whisper large-v3 on the server, and the AI fills answers the rules missed (always marked "check this").
- **On a phone, against your computer:** microphones and offline mode need HTTPS or `localhost`.
  Easiest: use the live link. Or a tunnel such as `cloudflared tunnel --url http://localhost:8000`.
- **Repo inside OneDrive on Windows?** OneDrive placeholders break `docker build` ("invalid file request Dockerfile").
  Build from a tar stream: `tar --exclude=./.git -cf - . | docker build -t asha-saathi-app -` then `docker compose up --no-build`.
  On some Windows PCs `localhost:8000` is taken by WSL: use http://127.0.0.1:8000.

## How it works

```
 Phone (PWA, works offline)                                   Server (FastAPI, Docker)
 ─────────────────────────────────────────────                ─────────────────────────────
  speak ──► speech-to-text ─┬─ online:  ───────────────────►  /api/transcribe ─► Groq Whisper (or Sarvam)
                            ├─ offline: Tamil Whisper on the phone (Transformers.js + ONNX Runtime, in a worker)
                            └─ fallback: Chrome speech / keyboard mic
  text ──► rule parser (Tamil + English numbers, yes/no, cue words)   ◄── main path, offline
       ├─► online, only for gaps ──────────────────────────►  /api/extract ─► LLM (gpt-oss-120b on Groq)
       └─► offline, only for gaps (pregnancy form, optional): FunctionGemma 270M on the phone
  answers ─► danger rules (plain code, form wording) ─► review ─► confirm
  confirm ─► official PDF filled on the phone (pdf-lib; Tamil drawn by the browser)
  saved in IndexedDB ─► sync when online (idempotent, phone UUIDs) ─►  /api/visits ─► SQLite or Postgres
                                                                       Supervisor view (PIN)
```

- **One template is the single source of truth:** [`frontend/assets/hbnc_home_visit.v1.json`](frontend/assets/hbnc_home_visit.v1.json)
  holds every field (Tamil + English wording), voice cue words, danger rules, counselling and the PDF layout. Phone and server both read it.
  A new ASHA form = a new template, not a new app ([`frontend/assets/forms.json`](frontend/assets/forms.json)).
- **AI never decides.** Numbers come from a deterministic rule parser first; the LLM only fills empty answers and everything it fills is marked "check this".
  `null` (not said) is never turned into "no". Danger signs are plain code with the form's own wording. Section D (referral) is the ASHA's own decision, never filled by voice.
- **Offline first.** A service worker caches the app; visits, drafts and PDFs live in IndexedDB until they are sent; every upload is idempotent, so a retry never duplicates.

## Offline models (downloaded once, then on the phone)

| Model | Size | What it does | Where it comes from |
| --- | --- | --- | --- |
| Tamil Whisper small, 8-bit ONNX | 293 MB | Tamil and mixed Tamil-English speech → Tamil text, on the phone's CPU | [Sathasivam16/whisper-tamil-small-ONNX](https://huggingface.co/Sathasivam16/whisper-tamil-small-ONNX): our conversion of [vasista22/whisper-tamil-small](https://huggingface.co/vasista22/whisper-tamil-small) (Speech Lab, IIT Madras; Bhashini; Apache-2.0) |
| Whisper base, 8-bit | 80 MB | English speech, only if she works in English (optional) | [onnx-community/whisper-base](https://huggingface.co/onnx-community/whisper-base) |
| FunctionGemma 270M, fine-tuned | 570 MB | Fills answers the rules missed in the pregnancy form, each marked "check this" (optional) | [Sathasivam16/functiongemma-anc-ta-ONNX](https://huggingface.co/Sathasivam16/functiongemma-anc-ta-ONNX): our fine-tune on synthetic data; Gemma Terms of Use |

- The browser stores them in its Cache storage and is asked to keep them, so they work in airplane mode.
  The app is served by our server; the models come from Hugging Face (a copy in `MODELS_DIR` is used first).
- Why the Tamil model: on 84 held-out synthetic Tamil clips, the rules filled 72% of answers from its text,
  against 41% from the general Whisper small; on 20 clips it also beat Whisper large-v3-turbo (63% vs 44%).
  Scores, conversion steps and the fine-tune: [bench/README.md](bench/README.md).

## Tests

| | Command | Result |
| --- | --- | --- |
| Server (pytest, SQLite; also runs on Postgres with `TEST_DATABASE_URL`) | `cd backend && python -m pytest -q` | 36 passed |
| Phone code (Node test runner) | `node --test "frontend/tests/*.test.mjs"` | 111 passed |
| Answer extraction, newborn form (rule parser on Tamil/English transcripts) | `node scripts/eval_extraction.mjs` | 45/45 answers, 0 wrongly filled |
| Answer extraction, pregnancy form (100 held-out transcripts) | `node bench/rules_eval.mjs` | 271/271 answers, 0 wrongly filled |
| Dialects: Kongu, Madurai, Tanglish (written) | `node bench/dialect_eval.mjs` (`--holdout`) | 57/57 (27/27 held out) |

Python setup: `python -m venv .venv`, then `.venv/bin/pip install -r backend/requirements-dev.txt`
(Windows: `.venv\Scripts\pip ...`). Node 20+.

## Configuration

All settings are environment variables with safe defaults in [`docker-compose.yml`](docker-compose.yml);
put your own in `.env` (see [`.env.example`](.env.example)). Never commit `.env`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `LLM_API_KEY`, `STT_API_KEY` | empty | Groq key (free tier) for the online AI and server speech-to-text. Empty = offline parts only. |
| `LLM_MODEL` / `STT_PROVIDER` | `openai/gpt-oss-120b` / `groq` | Switch to Sarvam (`sarvam-105b`, `STT_PROVIDER=sarvam`) by config only. |
| `STT_LANGUAGE` | `ta-IN` | Default listening language; the phone sends the chosen app language with each clip. |
| `DEMO_ASHA_PIN` / `DEMO_ANM_PIN` | `1111` / `1234` | PINs of the demo logins (5 wrong tries in a minute lock that account for a minute). |
| `AUTH_SECRET` | empty | Signs login tokens; empty = a random secret kept in the database. |
| `APP_PORT` | `8000` | Port on your computer. |
| `DATABASE_URL` | empty | Postgres instead of SQLite (used on Render). |
| `MODELS_DIR` | `./models` | Optional local copy of the offline models, served at `/models/` and used before Hugging Face (faster on a demo laptop). Layout: `<MODELS_DIR>/Sathasivam16/whisper-tamil-small-ONNX/`, `<MODELS_DIR>/Sathasivam16/functiongemma-anc-ta-ONNX/`. Empty folder = phones download from Hugging Face. |

## Deploy

Render free plan via [`render.yaml`](render.yaml) (Docker web service + free Postgres, Singapore):
see [docs/DEPLOY.md](docs/DEPLOY.md). Every push to `main` redeploys.

## Project layout

```
backend/app/
  main.py          API routes: health, extract, transcribe, beneficiaries, visits, PDFs, verify
  extraction.py    LLM prompt + checks (fills gaps only)      llm.py   Groq / Sarvam / Ollama adapter
  stt.py           server speech-to-text (Groq Whisper / Sarvam)
  records.py db.py storage (SQLite or Postgres), idempotent sync
  validation.py    same rules as frontend/src/validation.js   template.py  loads the template
frontend/          PWA: plain ES modules, no build step
  assets/          hbnc_home_visit.v1.json (template), forms.json, blank official forms PDF, demo mothers
  src/app.js       screens          rules_parser.js  Tamil/English answer parser   danger_rules.js
  src/voice.js     recording + live waveform     whisper.js / whisper_worker.js  offline Whisper
  src/fg_extract.js / fg_worker.js  offline AI (FunctionGemma) for the pregnancy form
  assets/anc_home_visit.v1.json  pregnancy (ANC) form template
  src/pdf_fill.js  official PDF     sync.js  sending     store.js  IndexedDB     i18n.js  language
  src/beneficiary.js / card_voice.js  new birth card     sw.js  offline cache
scripts/           eval_extraction.mjs, sample_pdf.mjs, make_blank_forms.py, measure_layout.py
bench/             pregnancy-form, dialect and voice evaluations; FunctionGemma fine-tune (README.md)
docs/              PLAN.md (scope), ANALYSIS.md (findings, numbers), DEPLOY.md, source guidelines
```

## Limitations (honest)

- Synthetic data only; not tested with ASHA workers yet. Tamil labels need review by a native speaker.
- Offline voice (Tamil Whisper on the phone's CPU) takes about 8–17 s per sentence and still mishears some words,
  most in Madurai speech (29% of answers in our synthetic test, against 77% for standard Tamil): she can correct the words before "Fill form".
  All voice tests so far use synthetic (text-to-speech) clips, not real ASHA recordings.
- The offline AI sometimes guesses wrong; its answers are always marked "check this". Numbers from Tamil speech are left to the rules.
- Offline English voice needs its own 80 MB download; the Tamil model writes English words in Tamil letters.
- Two forms (newborn HBNC, pregnancy ANC) and two languages today; Hindi and other forms need their template and word lists.
- The free live server sleeps when idle (about a minute to wake), and its free database is deleted after 30 days.

## Source

Forms from *Home Based Newborn Care Operational Guidelines (Revised 2014)*, Ministry of Health and
Family Welfare, Government of India (Annexure 1a, 1b, 1c). Details and decisions: [docs/PLAN.md](docs/PLAN.md), [docs/ANALYSIS.md](docs/ANALYSIS.md).

Home screen picture: AI-generated illustration (Google Gemini) of an ASHA home visit; not a photo of real people.
