# ASHA Kural Visit Feed: how another system plugs in

**Enter once, every system listens.** The VHN or ASHA speaks a visit once. Any other system, such
as a PHC register, PICME, RCH or a merged state app, reads it from this feed, fills its own records,
checks the visit by its own rules and answers. The ASHA sees that answer on her phone.

Live demo consumer: `/consumer/` (PHC Register). It is a demo, not a government system, and it
uses only the three routes below.

## Access

- Each system has its own key, sent as `X-Consumer-Key`. Missing key: 401. Wrong key: 403.
  Feed switched off on the server: 404.
- A system sees **only its own area** (one PHC's ASHAs) and **only the fields on its allow-list**.
  It never receives free-text notes.
- Every read is logged (`feed_reads`: system, time, number of visits).
- All demo data is synthetic.

## 1. Read new visits

`GET /api/feed/visits?since=<next>&limit=50`

Leave out `since` on the first read. After that, send the `next` from the previous answer.
Nothing is missed or repeated. Polling every few seconds is enough, and it works on poor networks.

```json
{
  "events": [{
    "cursor": "2026-12-13T10:02:11+00:00|7f3c…",
    "type": "visit.created",
    "visit": {
      "id": "7f3c…", "template_id": "hbnc_home_visit", "visit_day": 7,
      "visit_date": "2026-12-13", "confirmed_at": "2026-12-13T10:01:40Z",
      "asha_id": "asha-1", "asha_name": "Selvi", "corrects": null,
      "danger_matches": [{"id": "baby_weight_very_low", "kind": "refer"}],
      "values": {"baby_weight_kg": 1.8, "baby_temp_f": 98.2, "baby_referred": "no"}
    },
    "beneficiary": {"id": "b…", "mother_name": "Meena", "village": "Kilnallur Pudur",
                    "birth_weight_g": 2100, "delivery_date": "2026-12-06"}
  }],
  "next": "2026-12-13T10:02:11+00:00|7f3c…"
}
```

- `type` is `visit.corrected` when the ASHA corrected an earlier visit. `corrects` holds that
  visit's id: replace the old record.
- Values keep their meaning: `null` means "not asked" and `"unknown"` means "she does not know".
  Neither ever means "no".

## 2. Answer

`POST /api/feed/acks` with the body `{"visit_id": "7f3c…", "status": "accepted" | "rejected", "reason": "Low weight: PHC needs a referral"}`

There is one answer per system per visit, and a new answer replaces the old one. Keep `reason` to
120 characters or fewer: the ASHA reads it on her phone.

## 3. What the ASHA's phone reads

`GET /api/visits/status` (ASHA login) returns `[{visit_id, consumer, status, reason, at}]`.

## Later

- **Merged state apps** (for example, Andhra Pradesh is merging 60 apps into Sanjeevani CareX):
  one system reads this feed instead of many. Nothing changes on our side.
- **ABDM:** the same events as FHIR records, linked to the mother's ABHA with consent.
- **Push:** webhooks for systems that want push instead of polling.
