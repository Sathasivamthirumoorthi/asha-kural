# Analysis before the build (28 Nov 2026)

What was checked before writing any feature code, what changed from the plan, and what is still open.

## 1. Environment

| Item | Found | Note |
| --- | --- | --- |
| Docker | Desktop 29.9.3, Compose v5.7 | `docker compose up --build` works; app healthy |
| Ollama | Native on Windows; `qwen3:1.7b`, `qwen3`, `mistral`, `nomic-embed-text` | No `gemma3n` pulled yet. Runs 67% CPU / 33% GPU |
| Container → host Ollama | `host.docker.internal:11434` reachable | `/api/health` shows `reachable: true` |
| RAM | 16 GB | Fine for 1-4B models; tight for 8B + Docker |
| GitHub | `gh` logged in, `repo` scope | Repo is private (flip to public before submission if judges need it) |

## 2. Assets

The plan expected `HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf` and `hbnc_home_visit.v1.json` to exist. Neither was on disk, so both were rebuilt:

- **Blank forms PDF**: `scripts/make_blank_forms.py` takes pages 26–32 of the guidelines PDF and turns them upright.
  - Output page 1 = 1a (book p.16), 2–3 = 1b (p.17–18), 4–7 = 1c (p.19–22).
  - **The pages are vector, not scanned.** The plan's risk "scanned pages, alignment" is smaller than expected: lines are exact.
  - The turn is baked into the content (792 × 612 pt landscape, no `/Rotate`). pdf-lib and pdf.js both see the upright page with origin bottom-left, so box coordinates need no rotation math.
- **Template JSON**: drafted from the form text. 44 visit fields (header 1, A 9, B 5, C 7, D 8, E 9, sign 5) plus 17 card fields from Annexure 1a listed in `header_from_beneficiary`, 20 danger rules, 7 counselling items. The plan mentioned 58 fields; the difference is how the original draft split fields, not missing form rows. Check against your original if you find it.
  - Each rule has the form wording verbatim (`form_text`) and, where the form names a medicine, a `screen_text` without it (`medicine_hidden: true`), per plan section 4.
  - `pdf_layout` is `null` until Phase 1 measuring.
  - Tamil labels are my drafts. **They need a Tamil speaker's review.**

## 3. Form facts that affect the build

1. **Page numbers.** The plan's demo says "danger text from the form, page 20" for weight < 1.8 kg. That is the *book* page (PDF page 30, our page 5). The template stores both `pdf_page` and `book_page`; show `book_page` on screen.
2. **Section D (referral)** has only Yes/No + "write date, reason and place". Marked `worker_only`; server rejects it from extraction.
3. **Sepsis (E)** rule text: signs 1–3 count only if newly developed; ≥ 2 → sepsis text; exactly 1 → visit every day. Encoded as a `special: sepsis_count` rule.
4. **E7 "Respiratory rate > 60"** is yes/no on the form. The app adds `breath_count_per_min` (breath timer) and derives E7 from it. Marked `app_addition`.
5. **Jaundice** rule depends on visit day (since day 1, or still present after day 14): `special: jaundice_day1_or_after_14`.
6. **Section B** spans pages 19–20 and **C** spans 20–21; rows carry their own `pdf_page` where they differ from the section.
7. **Bottom block of page 22** (ASHA/ANM names, DPT 1, observations, signatures) is per-form, not per-day. Only `asha_name`, `facilitator_name`, `dpt1_*`, `worker_notes` are modelled.
8. **Annexure 1b** (Day 1 first exam) stays out of scope, as planned; Day 1 uses the 1c column.

## 4. Phase 0 extraction test (go/no-go input)

One Tamil sentence, `qwen3:1.7b`, Ollama structured output, temperature 0, thinking off:

> "எடை இரண்டரை கிலோ, வெப்பநிலை தொண்ணூற்றெட்டு புள்ளி நாலு" (expected: weight 2.5, temp 98.4)

| Run | weight | temp | time |
| --- | --- | --- | --- |
| cold | 2 | 98 | 86 s (model load) |
| warm | 2 | 94 | 13 s |

**Reading:** a 1.7B model does not handle Tamil number words, and 13 s is at the plan's 15 s timeout. This is the plan's own Phase 2 go/no-go case, seen early:

- Make the **rule parser the main path for numbers** (weight, temperatures, counts). Use the LLM for yes/no and free text, or as the "speak a section" bonus.
- Try a larger model (`qwen3` 8B, `gemma3n:e4b`) on the same sentence before choosing `LLM_MODEL`; expect slower on this machine.
- Hosting with CPU-only Ollama will be slower than this laptop. A hosted OpenAI-compatible endpoint (`LLM_PROVIDER=openai_compatible`) is already supported by `llm.py`.

## 5. Still open (needs you)

| # | Question | Needed by |
| --- | --- | --- |
| 1 | ta-IN speech quality with numbers on the demo phone (use the test card on the home page over HTTPS) | Tonight (Phase 0) |
| 2 | Tamil labels and rule-parser word list checked by a Tamil speaker | Phase 2 |
| 3 | Host for the live link (HTTPS, persistent volume, RAM for Ollama or a hosted LLM) | 29 Nov evening |
| 4 | Judging criteria from the hackathon dashboard (login required, not read) | Tonight |
| 5 | `NotoSansTamil-Regular.ttf` not yet in `frontend/assets/` (needed for Phase 4 PDF fill). Get it from Google Fonts (OFL licence) | Phase 4 |
| 6 | Repo visibility: private now; judges may need public | Submission |
