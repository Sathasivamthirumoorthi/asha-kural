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
- The free disk is wiped on every restart, so **all data (visits, beneficiaries, PDFs) is in Postgres**.
- The free database is **deleted 30 days after creation** (fine for the hackathon; export first if needed).
- Offline voice models are **not** on Render: phones download Whisper from Hugging Face once
  (Home → "Offline voice", on Wi-Fi).

## Switching to Sarvam later

Change `LLM_BASE_URL`, `LLM_MODEL`, `LLM_REASONING_EFFORT`, `STT_PROVIDER` and the two keys in the
Render dashboard (Environment), as in `.env.example`. No code change.
