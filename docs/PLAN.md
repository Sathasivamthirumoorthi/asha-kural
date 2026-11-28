# ASHA Saathi: Solo Prototype Plan (HBNC only)

> **Event:** Build for Bharat by Scaler (voice partner: Wispr Flow). Theme: "One idea. A voice-first India."
> **Plan date:** 28 Nov 2026, 19:45 IST. **Submit by:** 30 Nov afternoon. **Live link must work until:** 2 Dec.
> **Builder:** one person. **Replaces:** `ASHA_Saathi_Hackathon_PWA_Plan_v3.md` for the build. Keep v3 for the deck's "roadmap" ideas.
> **Status:** plan only. Nothing is implemented yet.

---

## 1. Can one person build this?

Yes, if the scope stays fixed to **one form (HBNC home visit), one language, one demo phone**. Estimated work: **about 28 to 32 focused hours**. Time available from tonight to submission: **about 36 to 40 hours**, minus sleep and Round 1 activities. That is tight but possible, with no slack for new features.

What makes it possible:

- **No OCR / import.** The official form and its template already exist (section 3).
- **One form, hardcoded.** No template list, no template builder, no versioning UI.
- **Box positions measured once by you**, not by an AI.
- **Gemma offline is last** and can be cut without breaking the demo.

---

## 2. Scope

**In (the HBNC health mission, end to end):**

1. Visits due today (HBNC schedule: days 1, 3, 7, 14, 21, 28, 42).
2. Mother/baby record with the Annexure 1a card fields, prefilled into each visit.
3. HBNC Home Visit Form (Annexure 1c), sections A to E, for today's visit day.
4. Voice fill: browser speech to text, Ollama extraction, rule-based number parser fallback.
5. Validation, follow-up questions, null vs unknown.
6. Danger-sign check in plain code, using the form's own wording and thresholds; worker sets Section D (referral) herself.
7. Counselling checklist (marked as an app addition).
8. Confirm and Save, offline storage, sync with no duplicates.
9. Fill the official PDF (the day's column) and download it.
10. ANM view: list visits, open PDFs, mark Verified.

**Out (say "roadmap" in the deck):**

- OCR / import of new forms, template builder, other forms (ANC, HBYC).
- Annexure 1b (Day 1 first examination) as a separate form. Day 1 uses the 1c form.
- Whisper backup, second language, encryption, login, incentive calculation, state app integration (PICME / Shaishav).

**Stretch (only if everything above works):** Gemma 3n offline extraction in the browser.

---

## 3. Assets we already have

| File | What it is | Used for |
| --- | --- | --- |
| `HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf` | Official blank forms from the MoHFW 2014 HBNC guidelines, pages turned upright. Page 1 = 1a card, pages 2-3 = 1b, pages 4-7 = 1c. | The PDF that gets filled |
| `hbnc_home_visit.v1.json` | Draft template: 58 fields, sections header/A/B/C/D/E/sign, 14 danger rules with exact form text and page, counselling items, Tamil label drafts | Renders the form, drives validation, extraction schema and danger rules |
| `Revised_Home_Based_New_Born_Care_Operational_Guidelines_2014.pdf` | Source document | Citations in the deck |

**Missing from the template (do in Phase 1):** the x/y/w/h of each box per day column on the PDF pages (section 8).

---

## 4. Decisions (fixed for the prototype)

| Topic | Decision | Change only if |
| --- | --- | --- |
| Language | **Tamil (ta-IN)** for speech, labels and follow-ups; English shown under each label | Phase 0 test shows ta-IN speech is unusable on the demo phone; then switch to Hindi (hi-IN) and adapt the parser |
| Speech to text | Browser Web Speech API (`ta-IN`), plus typed text | — |
| Extraction | Ollama on the backend, model set by env var; rule parser when Ollama is down or slow | — |
| Offline extraction | Rule parser + manual entry. Gemma 3n only as stretch | — |
| Temperatures | Stored in °F (the form uses °F); spoken °C converted | — |
| Medicine text from the form's "Action taken" column | **Not shown on screen.** Printed on the PDF because it is part of the official form | Team decides otherwise before Phase 3 |
| Danger signs | Plain code only, form wording only, "not checked" when a field is empty; worker decides referral | Never |
| Data | Synthetic only | Never |
| Users | No login. One demo ASHA. ANM view behind a PIN | — |
| Hosting | Decided by 29 Nov evening (needs HTTPS, persistent volume, enough RAM for Ollama) | — |

---

## 5. The flow

```
Open app (PWA, works offline after first visit)
  |
Visits due today  <- computed on the phone from date + place of delivery
  |
Open mother/baby -> HBNC form for today's visit day (header prefilled from the 1a card)
  |
Section by section (A, B, C, E):
   tap "Speak section" or "Speak" on one field
   -> ta-IN speech to text -> transcript shown, editable
   -> extract(transcript, section fields) -> values, only what was said, rest null
   -> validate (type, range, allowed values)
  |
Follow-ups for empty fields (Yes / No / Don't know)
  |
Danger-sign panel (plain code, form wording) -> worker fills Section D herself
  |
Counselling checklist
  |
Review all -> Confirm and Save -> next visit date shown
  |
Fill official PDF (day column) -> saved on phone -> "Pending sync"
  |  (online)
Sync: mother/baby first, then visit + PDF, with idempotency key -> "Synced"
  |
ANM view: visits per baby, PDFs, Verify
```

---

## 6. Architecture

```
Phone (Chrome, PWA)                          Server (Docker)
-------------------                          ---------------
index.html + JS modules                      FastAPI (Python 3.11)
  form_renderer   <- hbnc_home_visit.v1.json   /api/health
  voice (Web Speech ta-IN)                     /api/beneficiaries
  extract_client  ---- online ------------->   /api/extract  -> Ollama (LLM_MODEL)
  rules_parser (offline fallback)              /api/visits   -> SQLite + PDFs in DATA_DIR
  validation (same rules as server)            /api/visits/{id}/verify
  danger_rules
  pdf_fill (pdf-lib + Noto Sans Tamil)       Ollama container (model pulled at start)
  store (IndexedDB)
  sync
service worker (app shell, template, PDF, font)
```

### Config (env vars, never in the repo)

```env
LLM_PROVIDER=ollama              # ollama | openai_compatible
LLM_BASE_URL=http://ollama:11434
LLM_MODEL=gemma3n:e4b            # pick after the Phase 2 test; any Ollama model
LLM_TIMEOUT_SECONDS=15
LLM_API_KEY=                     # only for openai_compatible
DEMO_ANM_PIN=
MAX_TRANSCRIPT_CHARS=2000
RATE_LIMIT_PER_MIN=30
DATA_DIR=/data                   # SQLite + filled PDFs; must be a persistent volume
EMERGENCY_NUMBER=108
```

### Folder layout

```
asha-saathi/
  README.md
  Dockerfile
  docker-compose.yml            # app + ollama, volumes for DATA_DIR and models
  .env.example
  backend/
    app/
      main.py                   # routes
      config.py
      models.py                 # Pydantic: Beneficiary, Visit
      db.py                     # SQLite
      llm.py                    # Ollama adapter (+ openai_compatible)
      extraction.py             # prompt, call, parse, strip unknown keys
      validation.py             # same rules as the browser
    tests/
      test_validation.py
      test_idempotency.py
  frontend/
    index.html
    manifest.webmanifest
    sw.js
    assets/
      hbnc_home_visit.v1.json
      HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf
      NotoSansTamil-Regular.ttf
    src/
      app.js                    # screens and navigation
      schedule.js               # visits due, visit day, next visit
      form_renderer.js
      voice.js
      extract_client.js
      rules_parser.js           # Tamil + English numbers, yes/no, units
      validation.js
      danger_rules.js
      pdf_fill.js
      store.js
      sync.js
      dev_box_picker.js         # dev-only page to measure PDF box positions
  sample-data/
    beneficiaries.json          # 5 synthetic mothers/babies at different visit days
    transcripts.json            # 20 test sentences + expected values
  scripts/
    eval_extraction.py
```

---

## 7. Data model

**Beneficiary (mother + baby, from the 1a card):** `id` (UUID made on the phone), village, sub_center, block, mother_name, father_name, delivery_date, delivery_place, delivery_mode, baby_sex, still_birth, breastfeeding_started, discharge dates, birth_weight_g, birth_registration, mcts_id (synthetic), created_at.

**Visit:** `idempotency_key` (UUID, also the visit ID), beneficiary_id, template_id + version, visit_day, visit_date, values (JSON), field_status (JSON), danger_matches, danger_not_checked, counselling_given, confirmed_at, worker_name, pdf_path, synced_at, verified_by, verified_at, capture (asr, extraction engine, model).

**Rules:**

- `null` = never said; `"unknown"` = worker answered "don't know"; never turn either into `"no"`.
- A confirmed visit is locked. A correction is a new visit for the same day (the latest one wins on the PDF).
- Repeated upload with the same key returns the stored record (no duplicate).
- Server re-validates values and rejects unknown keys, and rejects any value for `worker_only` fields that came from extraction.

---

## 8. PDF filling (no OCR)

1. **Measure boxes once (Phase 1, about 1.5 h).** A dev-only page renders each upright PDF page with pdf.js; you click the corners of each box and it prints JSON. Measure:
   - Page 1 (1a card, top copy): each header field.
   - Pages 4 to 7 (1c): one row per field and the 7 day columns (1, 3, 7, 14, 21, 28, 42). Store row y-positions and column x-positions separately; a cell = row × column, so you measure about 30 rows + 7 columns, not 200 cells.
2. Save as `pdf_layout` in `hbnc_home_visit.v1.json`.
3. **Fill (Phase 4):** pdf-lib + fontkit + Noto Sans Tamil. For a visit on day N, write each value into column N. Yes/No as "Y"/"N", "Don't know" as "?", null left blank. Numbers with units as on the form. Shrink text to fit; never overflow the cell.
4. When a baby has earlier visits stored, fill their columns too, so one PDF shows the whole series.
5. Footer: "Filled from voice, confirmed by worker. Synthetic data. ASHA Saathi prototype."
6. Note: the source pages are scanned images, so check alignment visually on 2 or 3 test visits.

---

## 9. Extraction and the Tamil number parser

**Prompt rules:** return JSON with only the keys of the current section; only what was said; `null` if missing or unclear; never infer, diagnose or recommend; never fill Section D or any `worker_only` field; on self-correction use the last value; return the transcript snippet for each value. Ollama call with `format` = JSON schema of the section and `temperature: 0`.

**After the LLM (plain code):** parse, drop unknown keys, check allowed values and ranges, check each snippet is in the transcript (else "needs review"), merge into the form.

**Rule parser (fallback and offline), Tamil + English:**

- Digits: "2.6", "98.4", "2600".
- Tamil number words, including compounds: ஒன்று … பத்து, இருபது … தொண்ணூறு, நூறு; தொண்ணூற்றெட்டு (98), நாற்பத்தெட்டு (48).
- Fractions and decimals: அரை (½), இரண்டரை (2.5), "புள்ளி" for the decimal point (தொண்ணூற்றெட்டு புள்ளி நான்கு = 98.4).
- Units: கிலோ / kg, கிராம் / g (2600 g → 2.6 kg), டிகிரி.
- Yes/no: ஆமா / ஆம் / இருக்கு = yes; இல்லை / இல்ல = no; தெரியாது = unknown.
- Field cue words to tie numbers to fields: எடை (weight), வெப்பநிலை / காய்ச்சல் (temperature), மூச்சு (breaths), பேட் (pads), சாப்பாடு (meals).

Budget 3 hours for the parser and its tests. Ask a Tamil speaker to check the word list.

---

## 10. Danger rules (from the template)

- Run in `danger_rules.js` after every change and on the review screen.
- Each match shows: "Danger sign on the form (page N): <form_text>", with medicine wording hidden (decision in section 4).
- Rule with an empty field → "Not checked: <field label>".
- **Sepsis (section E):** count "yes" across the 8 signs. Signs 1 to 3 count only if they were "no" or absent on the previous visit. 2 or more → show the form's sepsis text. Exactly 1 → show the form's "visit every day" text.
- "Not gaining weight" compares with the previous visit's weight; first visit → "Not checked".
- The app never ticks Section D. The worker does.
- Show the emergency number from config.

---

## 11. API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Online check |
| GET, POST | `/api/beneficiaries` | List, create (client UUID; idempotent) |
| POST | `/api/extract` | `{ section, transcript }` → `{ values, snippets, engine, model }` |
| POST | `/api/visits` | Multipart: visit JSON + filled PDF; idempotent |
| GET | `/api/visits` | ANM view (PIN) |
| GET | `/api/visits/{id}/pdf` | Filled PDF (PIN) |
| POST | `/api/visits/{id}/verify` | ANM marks Verified (PIN) |

Protection: transcript length cap, upload size cap, per-IP rate limit, PIN on ANM routes.

---

## 12. Build phases (solo)

Times are focused hours. Each phase ends with something that runs on the demo phone.

| # | When | Hours | Build | Done when |
| --- | --- | --- | --- | --- |
| 0 | 28 Nov, 20:00 to 22:00 | 2 | Read the judging page. **Scaffold our own Docker setup** (no template from the organisers): `Dockerfile` (python:3.11-slim, FastAPI serves the `frontend/` folder as static files), `docker-compose.yml` (app + `ollama/ollama`, volumes `data` and `ollama_models`), `.env.example`. Repo + `docker compose up`. Pull model, time one extraction. Phone over HTTPS (tunnel). 15-min test: ta-IN speech on the phone with numbers. WebGPU check (for stretch). | App "hello" opens on the phone over HTTPS; Ollama answers in under ~10 s; language confirmed |
| 1 | 28 Nov 22:00 to 29 Nov 01:30 | 3.5 | PWA shell; IndexedDB store; synthetic beneficiaries; `schedule.js` (visit day, due today, overdue, next visit; C-section starts at day 7); form renderer from the template (sections, Tamil + English labels, hidden_unless); manual entry. Measure PDF boxes with the dev picker. | Due-today list works; one visit can be filled by hand; `pdf_layout` saved |
| — | 29 Nov 01:30 to 08:30 | — | Sleep | — |
| 2 | 29 Nov 08:30 to 13:30 | 5 | `voice.js` (ta-IN, live text, restart on silence, errors); per-field and per-section recording; `/api/extract` with Ollama structured output; `rules_parser.js` with Tamil numbers; AUTO engine switch; snippet check; 20 test sentences + eval script. | Most of 20 sentences fill correctly; missing stays empty |
| 3 | 29 Nov 14:00 to 18:00 | 4 | Validation (browser + server); follow-ups; null vs unknown; `danger_rules.js` incl. sepsis count; Section D worker-only; counselling checklist; breath timer; review screen; Confirm and Save; next visit date. | Visit can't save without confirm; danger text shows for a test baby; Round 1 activities done today too |
| 4 | 29 Nov 18:30 to 21:30 | 3 | `pdf_fill.js` (day column, earlier visits, Tamil font, fit text); preview + download; save PDF in IndexedDB. | Filled official PDF looks right for 3 test visits |
| 5 | 29 Nov 21:30 to 30 Nov 00:30 | 3 | Sync (beneficiaries first, then visits + PDF, idempotency key, retry on `online`/open/button); server storage in `DATA_DIR`; ANM view with PIN, PDFs and Verify; choose host. | Offline visit syncs once with no duplicates; ANM sees it and verifies |
| — | 30 Nov 00:30 to 07:30 | — | Sleep | — |
| 6 | 30 Nov 07:30 to 10:30 | 3 | Deploy to host; HTTPS; persistent volume; test on mobile data; restart test; service worker versioning; error states; demo data reset. **Stretch:** Gemma 3n only if all of this is done by 09:30. | Live link works on the phone; data survives a restart |
| 7 | 30 Nov 10:30 to 15:00 | 4.5 | Record video (2 takes), deck, README, final eval numbers, submit. | All four deliverables submitted |

**Total:** about 28 focused hours + 4.5 h for deliverables.

**Go / no-go**

- End of Phase 0: ta-IN speech bad on numbers → switch to hi-IN, or keep ta-IN for words and let numbers be typed. Ollama slow → smaller model.
- End of Phase 2: extraction poor → per-field voice + rule parser is the main path; LLM is the "speak a section" bonus.
- End of Phase 4: if PDF alignment is off, ship a clean generated summary PDF in the form's layout and show the official PDF fill as "in progress".
- 30 Nov 09:30: no Gemma unless deploy is finished.

**Cut order:** Gemma → ANM Verify button (keep list) → filling earlier visits' columns → breath timer → counselling checklist → offline queue (simple retry).

**Never cut:** due-today list, voice to form, validation, danger-sign display, confirm, saved/synced status, filled official PDF, the video.

---

## 13. Test set and evidence

`sample-data/transcripts.json`, 20 items, spoken Tamil written in Tamil script, for example:

- Section A: "ஒரு நாளைக்கு மூணு தடவை சாப்பிடுறாங்க, ரெண்டு பேட் மாத்துறாங்க, குழந்தை கதகதப்பா இருக்கு"
- Section C: "எடை இரண்டரை கிலோ, வெப்பநிலை தொண்ணூற்றெட்டு புள்ளி நாலு"
- Section E: "மூச்சு அறுபத்தைந்து, தொப்புள்ல சீழ் இல்லை"
- One self-correction, two with missing answers, two in English, one mixed.

`scripts/eval_extraction.py` prints, per engine (Ollama model, rule parser): field accuracy, wrongly filled missing fields (target 0), seconds per extraction. These numbers go in the deck.

---

## 14. Demo script (3 minutes)

1. Problem: 6 to 7 HBNC visits per newborn, paper form, hands busy with scale, thermometer and watch.
2. Phone: "Visits due today" → synthetic baby on day 7; header already filled.
3. Section A spoken in Tamil → fields fill, snippets highlighted.
4. Section C: weight and temperature by voice; breath count with the timer.
5. One empty field → follow-up → "Don't know" stays "Don't know".
6. Second test baby: weight under 1.8 kg → danger text from the form, page 20; worker ticks referral herself.
7. Confirm → filled official PDF, day-7 column → "Pending sync".
8. Airplane mode: record a visit with the rule parser → turn online → "Synced".
9. ANM view → PDF → Verify.
10. Accuracy numbers from the 20 sentences.

Keep a backup recording and manual entry ready.

---

## 15. Checklist

**Tonight**
- [ ] Judging page read. Own Docker scaffold (Dockerfile + compose + .env.example) runs.
- [ ] Repo, compose, Ollama model pulled and timed.
- [ ] ta-IN speech tested on the demo phone.
- [ ] Template JSON copied into the app; Tamil labels sent to a Tamil speaker to check.
- [ ] Danger rules checked against PDF pages 19 to 22.

**Build**
- [ ] Due-today list correct for 5 synthetic babies.
- [ ] Voice fills sections; empty stays empty.
- [ ] Validation in browser and server.
- [ ] Danger text shows; Section D only by the worker; "not checked" for empties.
- [ ] Filled official PDF aligned.
- [ ] Offline save, sync once, no duplicates.
- [ ] ANM view with PIN.

**Submit**
- [ ] Live link on mobile data; survives restart.
- [ ] Video public; deck; README with run steps and `.env.example`.
- [ ] Round 1 done before end of 29 Nov.
- [ ] Synthetic data only; no secrets in the repo; deck claims match tests.

---

## 16. Risks

| Risk | Mitigation |
| --- | --- |
| ta-IN speech mishears numbers | Editable transcript, rule parser, typed numbers, hi-IN fallback |
| Ollama slow on the host | Smaller model; `openai_compatible` by config; rule parser |
| PDF boxes misaligned (scanned pages) | Measure carefully; test 3 visits; summary PDF fallback |
| Danger display read as medical advice | Form wording only, medicine text hidden, worker decides, "not checked" for empties; said in video |
| Solo builder runs out of time | Fixed scope, cut order, no new features after Phase 3 |
| Host not ready on 30 Nov | Choose host by 29 Nov evening; deploy a hello-world then |
| Form outdated (2026 SSBSK) | Say "2014 HBNC format" in the deck; template is swappable (roadmap) |
