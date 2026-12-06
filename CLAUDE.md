# ASHA Kural: notes for Claude

- Plan of record: `docs/PLAN.md` (scope is fixed: HBNC Annexure 1c only, Tamil, one demo phone). Findings and open questions: `docs/ANALYSIS.md`.
- `frontend/assets/hbnc_home_visit.v1.json` is the single source of truth for fields, danger rules and PDF layout. Browser and server both read it.
- Keep `backend/app/validation.py` and `frontend/src/validation.js` in sync.
- Hard rules: `null` (never said) and `"unknown"` (don't know) are never turned into `"no"`. Section D / `worker_only` fields never come from extraction. Danger display uses form wording only; medicine wording hidden on screen. Synthetic data only.
- Blank-forms PDF pages are upright landscape 792 × 612 pt, origin bottom-left, no `/Rotate`. Rebuild with `python scripts/make_blank_forms.py`.
- Frontend is plain ES modules, no build step. Bump `VERSION` in `frontend/sw.js` when shell files change.
- Run: `docker compose up --build` (uses host Ollama via host.docker.internal). Tests: `cd backend; ..\.venv\Scripts\python -m pytest -q` and `node --test "frontend/tests/*.test.mjs"`.
- Extraction: `frontend/src/rules_parser.js` (Tamil/English numbers, yes/no, cue words from the template's `voice_cues`) is the main path for numbers; the LLM only fills gaps (`extract_client.js` `mergeResults`). Eval: `node scripts/eval_extraction.mjs [--llm] --verbose`.
- Providers are config only: LLM via `llm.py` (Ollama or OpenAI-compatible: Groq now, Sarvam later), server speech-to-text via `stt.py` + `/api/transcribe` (Groq Whisper / Sarvam Saaras; `STT_PROVIDER=browser` = phone speech). Keys live in `.env` only.
- New birth / HBNC card (1a): `frontend/src/beneficiary.js` (checks, kg → g, schedule fields locked once a visit exists); screens `#/new` and `#/b/<id>/edit` in `app.js`. A newer `updated_at` replaces the server copy. Card voice: `card_voice.js` (rules) + `/api/extract` section `card` (fields and cue words in the template's `card_voice`); `openVoicePanel` in `app.js` is shared by visit and card.
- PDF fill: `frontend/src/pdf_fill.js` (pdf-lib in `frontend/vendor/`). Non-Latin (Tamil) text is drawn by the browser canvas and embedded as an image, because pdf-lib cannot shape Tamil. Referral details (D1/D2) go in the blank action column.
- Sync: `frontend/src/sync.js` → `POST /api/beneficiaries`, `POST /api/visits` (multipart: visit JSON + pdf), idempotent on the phone's UUID; storage in `backend/app/records.py`. Every record belongs to the uploading ASHA (`asha_id`).
- Logins: `backend/app/auth.py` (demo accounts, mobile number + PIN, HMAC token, `Authorization: Bearer`) and `frontend/src/auth.js` (offline re-login via a saved PIN hash). Each person's phone data is its own IndexedDB (`store.useUser`). ANM routes need an ANM login and show only her ASHAs.
- Offline voice: `frontend/src/whisper.js` (Transformers.js + vendored ONNX Runtime; models cached in the browser). Every module app.js imports must be in `sw.js` SHELL (`sw_shell.test.mjs`). Gemma (`gemma.js`, `/dev/gemma.html`) is a dev experiment only: the app does not import it.
- `pdf_layout` in the template is generated: `python scripts/measure_layout.py` (needs pymupdf). Do not hand-edit it.
