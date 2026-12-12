# Deploy on Render (free)

`render.yaml` at the repo root is a Render **Blueprint**: it creates the web service (Docker, free plan,
Singapore) and a free Postgres database, and wires `DATABASE_URL` between them.

## Steps (Render dashboard)

1. **New → Blueprint**, connect GitHub, and give Render access to the `asha-saathi` repository
   (private repos need the Render GitHub app to include this repo).
2. Pick the repo, branch `main`. Render reads `render.yaml` and shows: `asha-saathi` (web) and
   `asha-saathi-db` (Postgres).
3. Fill the secret values it asks for (they are `sync: false` in the file, never committed):
   - `LLM_API_KEY`: your Groq key
   - `STT_API_KEY`: the same Groq key
   - `DEMO_ANM_PIN`: a PIN for the ANM view
4. **Apply**. The first build takes a few minutes. The app URL is shown on the web service page
   (`https://asha-saathi-....onrender.com`).
5. Open `https://<url>/api/health`: expect `"status":"ok"` and `"llm": {..."reachable": true}`.

Every push to `main` redeploys automatically.

## What to know about the free plan

- The service **sleeps after 15 minutes** without traffic; the next request takes about **a minute**.
  The app sends a health request when it opens, so open the link a minute before a demo.
  `.github/workflows/keep-awake.yml` pings `/api/health` every 12 minutes until 3 Dec 2026 (judging),
  so the service stays awake. It uses ~1 GitHub Actions minute per run (private repo: 2,000 free/month).
- The free disk is wiped on every restart, so **all data (visits, beneficiaries, PDFs) is in Postgres**.
- The free database is **deleted 30 days after creation** (fine for the hackathon; export first if needed).
- Offline voice models are **not** on Render: phones download them from Hugging Face once
  (Home → "Offline voice", on Wi-Fi), including the Tamil Whisper (Sathasivam16/whisper-tamil-small-ONNX)
  and the offline AI (Sathasivam16/functiongemma-anc-ta-ONNX).

## Switching to Sarvam later

Change `LLM_BASE_URL`, `LLM_MODEL`, `LLM_REASONING_EFFORT`, `STT_PROVIDER` and the two keys in the
Render dashboard (Environment), as in `.env.example`. No code change.

## Hardening (29 Nov)

- Sync uploads give up after 75 s (a hanging village network no longer blocks sync) and retry every 3 min.
- The app asks the browser to keep its storage (`navigator.storage.persist()`), so unsynced visits are not cleared.
- Server speech-to-text failing (busy, rate limit, asleep) falls back to on-device Whisper if downloaded.
- Turbo Whisper is only recommended on phones with 6 GB RAM or more.
- Home shows "Demo data is from …, Reset" when the demo mothers were seeded on another day.
- "New version ready · Reload" appears when a deploy reaches an open app.
- Server: 10 wrong ANM PINs in a minute lock the PIN check for a minute; sync uploads are rate limited
  (120/min per IP); two uploads of the same record at once return the stored record, not an error.
- The production image leaves out `frontend/dev`, `frontend/tests` and `gemma.js`.
