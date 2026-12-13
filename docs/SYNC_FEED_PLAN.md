# Visit Feed: "enter once, every system listens" (build plan)

Status: built 13 Dec 2026 (v1.15.0): sections 3, 4, 5 and 6 are done; section 8 is roadmap. Work on `dev`; ask before any push.

## 1. The idea

Today the VHN writes a visit on paper, then types it again into PICME, RCH/ANMOL and the HMIS
monthly report. ASHA Kural becomes the **one place the visit is entered**. It publishes every
synced visit on a **Visit Feed** (an API). Any other system subscribes with its own key, pulls new
visits, fills its own records, **checks them by its own rules**, and sends back
**accepted / rejected + reason**. The VHN sees that answer on her phone.

```
VHN speaks visit ─► ASHA Kural phone ─► server (/api/visits, already built)
                                            │  Visit Feed  GET /api/feed/visits?since=…
                                            ▼
                         PHC Register (demo consumer, separate page, own key)
                           • fills its own table (its own column names)
                           • its own checks (PHC rules)
                           • HMIS monthly counts update live
                           • POST /api/feed/acks  {accepted | rejected, reason}
                                            │
VHN phone ◄── GET /api/visits/status ◄──────┘   "PHC register ✓" or "✗ referral needed"
```

Why a feed and not "we push into PICME": government systems have no public write API, and
changing them is slow. A feed lets them plug in when ready, on their side, with no change to the
VHN's work. If states merge their apps (Andhra Pradesh is merging 60 into Sanjeevani CareX), there
is **one** consumer instead of many: our side does not change. Later the same feed can serve ABDM
FHIR records (section 8).

What we say on stage: "PHC Register is our demo consumer, not a government system. PICME, RCH or
a merged state app plug in the same way."

## 2. What already exists (reuse, don't rebuild)

- Visits reach the server with an idempotency key: `frontend/src/sync.js` → `POST /api/visits`
  → `records.save_visit` (`backend/app/records.py`). Server re-validates values (`validation.py`).
- Each visit has `asha_id`; an ANM's scope = `auth.ashas_of(anm_id)`.
- Corrections: a new visit with `corrects` = old visit id; `list_visits` marks `superseded`.
- Demo reset: `records.reset_scope`.

Note: our server already refuses impossible values (422), so the consumer's rejection must be a
**PHC-specific rule**, not a range check we already do. That is also the realistic story: each
system has its own rules.

## 3. Backend (about 75 min)

### 3.1 Tables (`backend/app/db.py`, add to `TABLES`)

```sql
CREATE TABLE IF NOT EXISTS feed_acks (
  visit_id     TEXT NOT NULL REFERENCES visits(id),
  consumer_id  TEXT NOT NULL,
  status       TEXT NOT NULL,          -- accepted | rejected
  reason       TEXT,                   -- short, shown to the VHN
  at           TEXT NOT NULL,
  PRIMARY KEY (visit_id, consumer_id)  -- one answer per system; a new answer replaces the old
);
CREATE TABLE IF NOT EXISTS feed_reads (  -- audit: who read what, when
  consumer_id TEXT NOT NULL, at TEXT NOT NULL, visit_count INTEGER NOT NULL
);
```

### 3.2 Consumers (`backend/app/feed.py`, new)

Seeded in code like `auth.DEMO_USERS` (no admin screen):

```python
CONSUMERS = [{
  "id": "phc-register-kilnallur",
  "name": "PHC Register (demo)",
  "anm_id": "anm-1",                # sees only anm-1's ASHAs' visits
  "fields": [...],                  # allow-list: only what this system needs
}]
```

- Key from env `DEMO_CONSUMER_KEY` (add to `config.py`; empty = feed off). Compare with
  `hmac.compare_digest`. Never commit the key; set it in `.env` and on Render.
- Header: `X-Consumer-Key`. Missing → 401, wrong → 403.

### 3.3 Functions in `feed.py`

- `changes(consumer, since, limit=50)`: visits of the consumer's ASHAs where
  `(synced_at, id) > since`, ordered by `(synced_at, id)`. Cursor = `"<synced_at>|<id>"` (two visits
  can share a second, so the id breaks ties; no missed or repeated events).
  Each event:
  ```json
  {"cursor": "...", "type": "visit.created" | "visit.corrected",
   "visit": {"id", "template_id", "visit_day", "visit_date", "asha_id", "asha_name",
             "corrects", "danger_matches", "values": {only allow-listed keys}},
   "beneficiary": {"id", "mother_name", "village"}}
  ```
  `type` = `visit.corrected` when `corrects` is set (consumer replaces the old row).
  Writes one `feed_reads` row.
- `ack(consumer, visit_id, status, reason)`: visit must be in the consumer's scope (else 404);
  status in {accepted, rejected}; reason cut to 120 chars; upsert.
- `statuses(asha_id)`: all acks for her visits, with consumer name.
- `reset(scope)`: delete acks of those visits (call from `records.reset_scope` before deleting
  visits, foreign key).

### 3.4 Routes (`backend/app/main.py`)

| Route | Who | Returns |
|---|---|---|
| `GET /api/feed/visits?since=&limit=` | consumer key | `{events, next}` |
| `POST /api/feed/acks` `{visit_id, status, reason}` | consumer key | the stored ack |
| `GET /api/visits/status` | ASHA login | `[{visit_id, consumer, status, reason, at}]` |

Rate-limit the feed routes with the existing `rate_limit(request, "feed", 120)`.

### 3.5 Tests (`backend/tests/test_feed.py`)

1. No key 401, wrong key 403, feed off when key empty.
2. Only allow-listed value keys come out (no extra fields).
3. Scope: a visit of anm-2's ASHA never appears for the anm-1 consumer; ack on it → 404.
4. Cursor: 3 visits with the same `synced_at` → read with limit 2, then `next`: all 3, no repeat.
5. Correction → `visit.corrected` with `corrects`.
6. Ack twice → one row, latest wins; bad status → 422.
7. `/api/visits/status`: ASHA sees only her own visits' acks.
8. Demo reset also clears acks.

## 4. Demo consumer: "PHC Register" (about 60 min)

Separate page, same server, **uses only the public feed API** (no imports from the ASHA app), so it
behaves like an outside system:

- `frontend/consumer/index.html`, `frontend/consumer/consumer.js`,
  `frontend/consumer/rules.js` (pure functions, testable).
- Not in `sw.js` SHELL (it is not part of the phone app). Banner: "Demo consumer, not a government
  system. Synthetic data."
- First open asks for the consumer key once (kept in localStorage); on stage it is already set.

Behaviour:
1. Poll `GET /api/feed/visits?since=<cursor>` every 3 s (polling, not webhooks: works on venue
   wifi, no public callback URL). Cursor saved in localStorage.
2. **Map** each event into the register's own columns (e.g. `birth_weight_g` → "Birth wt (kg)",
   `visit_day` → "HBNC visit no."). A row shows "14 fields filled automatically, 0 typed".
   Corrections replace the old row and show "updated".
3. **Its own checks** (`rules.js`), then `POST /api/feed/acks`:
   - R1 (demo rejection): baby weight < 2.0 kg **and** baby not referred → rejected
     "Low weight: PHC needs a referral".
   - R2: danger sign matched and no referral recorded → rejected "Danger sign: referral missing".
   - else accepted.
   Rules must not duplicate our 422 checks (section 2 note). Confirm R1/R2 values pass our own
   validation before the demo.
4. **HMIS this month** tiles, counted from received events (latest per baby+day only):
   newborn home visits, low birth weight babies, referrals, danger signs found.
5. New rows flash green / red so the jury sees them arrive.

Test: `frontend/tests/consumer_rules.test.mjs` for R1, R2, mapping, HMIS counts (corrections
counted once).

## 5. Phone side (about 40 min)

- `frontend/src/sync.js`: after a sync run, and every 10 s while online and a visit screen is open,
  `GET /api/visits/status`; save `partner_status` on each matching visit in IndexedDB (store.put).
  Failure is silent (never blocks the VHN).
- `frontend/src/app.js`: badge on the visit row and the saved-visit screen:
  "PHC register ✓ accepted" / "PHC register ✗ Low weight: PHC needs a referral" / "waiting".
  A rejected visit points to the existing correction flow (new visit with `corrects`).
- `frontend/src/i18n.js`: Tamil + English strings for the three states.
- Bump `VERSION` in `frontend/sw.js` (shell files changed).

## 6. Feed doc for the jury (about 15 min)

`docs/FEED_API.md`: one page, the three routes, one example event, the ack, the privacy rules
(per-system key, field allow-list, area scope, read log). This is the "any system can plug in"
proof.

## 7. Build order and cuts

| # | Step | Time | Cut? |
|---|---|---|---|
| 1 | `feed.py` + tables + routes + tests | 75 min | keep |
| 2 | Consumer page: poll, map, table, ack accepted | 40 min | keep |
| 3 | Consumer rules R1/R2 + rejected ack | 20 min | cut 2nd |
| 4 | Phone badge from `/api/visits/status` | 40 min | keep |
| 5 | HMIS tiles | 20 min | cut 1st |
| 6 | `FEED_API.md` | 15 min | cut 3rd |

About 3.5 h with everything; core (1, 2, 4) about 2.5 h. Run all tests
(`pytest -q`, `node --test "frontend/tests/*.test.mjs"`) before merging `dev` → `main`.

## 8. Later (pitch as roadmap, do not build today)

- **Merged state apps** (CareX-style): one consumer, same feed. Simpler for us.
- **ABDM**: same events as FHIR bundles (`?format=fhir`), ASHA Kural registered as a health
  information provider; records linked to the mother's ABHA with consent.
- **Today's portals with no API**: "copy for PICME" helper (fields in PICME's order) so she pastes
  instead of typing.
- Webhooks for consumers that want push instead of polling.

## 9. Demo script (60 s)

1. Split screen: phone (VHN) left, PHC Register right. "Today she types this 3–4 times."
2. Speak a visit in Tamil, save. About 3 s later the row appears in the register, "14 fields filled,
   0 typed", HMIS +1. The phone shows "PHC register ✓".
3. Second visit: baby 1.8 kg, not referred. Register rejects; phone shows
   "✗ Low weight: PHC needs a referral". She corrects it by voice, the row updates to ✓.
4. "Enter once. Every system listens, and checks by its own rules. PICME, RCH or a merged state
   app plug into the same feed."

Stage risks: Render cold start (keep-awake runs until 14 Dec; open both screens 5 min before);
venue wifi (polling survives drops; the phone queues offline and syncs later, which is also a
good moment to show). Synthetic data only.

## 10. Questions to expect

- "You built both sides?" Yes: the consumer is a demo and uses only the public API with its own
  key, like any outside system would.
- "Will the government use it?" States are already merging apps (AP, 60 apps). A feed is the
  cheapest way to connect, and ABDM gives the standard format.
- "Privacy?" Per-system key, only the fields that system needs, only its own area, every read
  logged, synthetic data in the demo.
