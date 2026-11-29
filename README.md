# ASHA Saathi

Voice-first HBNC (Home Based Newborn Care) home visit form for ASHA workers. The worker speaks in Tamil, the app fills the official MoHFW 2014 **Annexure 1c** form, flags danger signs using the form's own wording, and produces the filled official PDF. Works offline, syncs later.

> Build for Bharat by Scaler (voice partner: Wispr Flow). Theme: "One idea. A voice-first India."
> **Prototype. Synthetic data only. Not medical advice: the worker decides every referral.**

## Status

Phase 5 done. See [docs/PLAN.md](docs/PLAN.md) for scope and phases, and [docs/ANALYSIS.md](docs/ANALYSIS.md) for findings and open questions.

| Phase | What | State |
| --- | --- | --- |
| 0 | Docker scaffold, health check, speech test page | done |
| 1 | PWA shell, IndexedDB, schedule, form renderer, PDF box measuring | done |
| 2 | Voice, `/api/extract`, Tamil rule parser, eval | done |
| 3 | Validation, follow-ups, danger rules, review, confirm | done |
| 4 | Fill official PDF | done |
| 5 | Sync, ANM view | done |
| 6 | Deploy | — |

## Live link

**https://asha-saathi-1eih.onrender.com** (Render free plan, Singapore; synthetic data only). It sleeps after 15 min without visitors: the first request then takes about a minute.

## Deploy

Render (free): see [docs/DEPLOY.md](docs/DEPLOY.md). `render.yaml` creates the web service and a free Postgres database.

## Run locally

Needs Docker Desktop. The LLM and server speech-to-text are set in `.env` (see [.env.example](.env.example)):

| Use | `.env` | Key |
| --- | --- | --- |
| Building / testing (now) | Groq: `LLM_MODEL=openai/gpt-oss-120b`, `STT_PROVIDER=groq` (Whisper large-v3) | Groq API key in `LLM_API_KEY` and `STT_API_KEY` |
| Later | Sarvam: `LLM_MODEL=sarvam-105b`, `STT_PROVIDER=sarvam` (Saaras v4) | Sarvam key |
| Free, local | Ollama `qwen3:1.7b` | none (weak on Tamil) |

Without keys the app still works: the phone uses its own speech recognition and the rule parser. After editing `.env`, restart with `docker compose up -d --force-recreate`.

```powershell
copy .env.example .env      # then set DEMO_ANM_PIN
docker compose up --build
```

Open http://localhost:8000.

> **Repo inside OneDrive?** OneDrive turns synced files into placeholders that Docker's build cannot read (`invalid file request Dockerfile`). Build from a tar stream instead:
> ```powershell
> tar --exclude=./.git --exclude=./.venv --exclude=./data -cf - . | docker build -t asha-saathi-app -
> docker compose up -d --no-build
> ``` Health: http://localhost:8000/api/health

Ollama in a container instead (deploy): set `LLM_BASE_URL=http://ollama:11434` in `.env`, then

```powershell
docker compose --profile ollama up --build -d
docker compose exec ollama ollama pull qwen3:1.7b
```

### On a phone

Speech recognition and service workers need HTTPS. Use a tunnel, e.g. `cloudflared tunnel --url http://localhost:8000`, and open the https URL in Chrome on Android.

### Tests (without Docker)

```powershell
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements-dev.txt
cd backend; ..\.venv\Scripts\python -m pytest -q
```

```powershell
node --test "frontend/tests/*.test.mjs"
```

### Extraction eval

```powershell
node scripts/eval_extraction.mjs --verbose          # rule parser only
node scripts/eval_extraction.mjs --llm --verbose    # + Ollama via /api/extract, and the merged result (server running)
```

### Official PDF

Saving a visit fills the official form on the phone (pdf-lib, offline): the 1a card (top copy) and the 1c form pages, one day column per visit, all earlier visits of the baby included. Sample output: [day 7, low-weight baby](docs/images/filled_1c_page19_meena_day7.png), [referral row](docs/images/filled_1c_page21_referral.png), [1a card](docs/images/filled_1a_card_meena.png). Regenerate samples: `node scripts/sample_pdf.mjs <out_dir>`.

### Offline voice (Whisper on the phone)

Home → "Offline voice": downloads Whisper (large-v3-turbo ~565 MB on phones with WebGPU, else base ~80 MB) into the browser. After that, the 🎤 works in airplane mode: speech is transcribed on the phone and the rule parser fills the form. For local development put the models in `MODELS_DIR` (served at `/models/`), else they download from Hugging Face. On Windows use `http://127.0.0.1:8000` if `localhost` is taken by WSL.

### Sync and ANM view

Visits are saved on the phone first and uploaded when the server is reachable: on app open, when the phone comes back online, after each save, or by tapping the ↻ badge. Beneficiaries go first, then visits with their filled PDF. Every record carries the phone's own UUID, so a retry never makes a duplicate. The **ANM view** (home screen → "ANM view", PIN = `DEMO_ANM_PIN`) lists synced visits per mother with refer signs, opens each PDF, and marks visits Verified. "Reset server demo data" there clears the server.

### Demo data

On first open the app loads 6 synthetic mothers from `frontend/assets/demo_beneficiaries.json`, dated relative to today: 5 are due today (days 1, 3, 7, 7, 14) and 1 is between visits. "Reset demo data" on the home screen re-seeds them.

## Layout

```
backend/app/        FastAPI: API + serves frontend/ as static files
  main.py           routes (/api/health works; others are stubs naming their phase)
  config.py         env settings
  template.py       loads frontend/assets/hbnc_home_visit.v1.json (single source of truth)
  validation.py     same rules as frontend/src/validation.js
  llm.py            Ollama / OpenAI-compatible adapter
  extraction.py     prompt + post-checks (Phase 2)
  db.py, models.py  SQLite in DATA_DIR, Pydantic models
frontend/           PWA (plain ES modules, no build step)
  assets/hbnc_home_visit.v1.json              template: fields, danger rules, counselling, pdf_layout
  assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf  official blank forms, upright
  src/*.js          one module per concern (see docs/PLAN.md section 6)
sample-data/        test transcripts for the extraction eval
scripts/
  make_blank_forms.py   rebuilds the blank-forms PDF from the guidelines
  measure_layout.py     reads the form's cell grid into template.pdf_layout (--check renders overlays)
  sample_pdf.mjs        fills the official PDF for 3 synthetic visits (alignment check)
  eval_extraction.mjs    accuracy numbers for the deck (rules / llm / hybrid)
docs/               plan, analysis, source guidelines PDF
```

## Config

All config is env vars; see [.env.example](.env.example). Never commit `.env`.

## Source

Forms from *Home Based Newborn Care Operational Guidelines (Revised 2014)*, Ministry of Health and Family Welfare, Government of India (Annexure 1a, 1b, 1c).
