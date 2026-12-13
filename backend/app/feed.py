"""Visit Feed: "enter once, every system listens". See docs/SYNC_FEED_PLAN.md and docs/FEED_API.md.

Another system (a "consumer", e.g. a PHC register, later PICME / RCH / a merged state app) reads the
visits our ASHAs synced, fills its own records, checks them by its own rules and answers
accepted / rejected + reason. The ASHA sees that answer on her phone.

Privacy: each consumer has its own key, sees only one ANM's ASHAs (its area), only the fields on its
allow-list, and every read is logged (feed_reads). Synthetic data only.
"""
import hmac
import json

from . import auth
from .config import get_settings
from .db import connect
from .records import SyncError, now

# Fields a PHC register needs (HMIS / RCH style). No free-text notes, no facilitator name.
PHC_FIELDS = {
    "hbnc_home_visit": [
        "visit_date", "baby_alive", "baby_weight_kg", "baby_temp_f", "baby_jaundice", "baby_eyes_pus",
        "baby_kept_warm", "baby_fed_properly", "baby_bcg", "baby_opv", "baby_hepb",
        "mother_temp_f", "mother_foul_discharge_fever", "mother_abnormal_speech_fits",
        "baby_referred", "baby_referral_date", "baby_referral_reason", "baby_referral_place",
        "mother_referred", "mother_referral_date", "mother_referral_reason", "mother_referral_place",
        "breath_count_per_min", "sepsis_fast_breathing",
    ],
    "anc_home_visit": [
        "visit_date", "anc_checkup_done", "ifa_daily", "calcium_daily", "td_dose", "weight_kg",
        "bp_systolic", "bp_diastolic", "hb_g_dl", "bleeding", "headache_vision", "fits", "swelling",
        "fever", "very_pale", "woman_referred", "referral_date", "referral_reason", "referral_place",
        "birth_place_planned", "benefit_registered",
    ],
}

# Seeded in code like auth.DEMO_USERS. The key comes from DEMO_CONSUMER_KEY (empty = feed off).
CONSUMERS = [
    {"id": "phc-register-kilnallur", "name": "PHC Register", "anm_id": "anm-1", "fields": PHC_FIELDS},
]

STATUSES = ("accepted", "rejected")


def consumer_for(key: str | None) -> dict:
    """The consumer that owns this key. 404 when the feed is off, 401 without a key, 403 for a wrong one."""
    configured = get_settings().demo_consumer_key
    if not configured:
        raise SyncError(404, "Visit feed is off")
    if not key:
        raise SyncError(401, "X-Consumer-Key needed")
    if not hmac.compare_digest(key.encode(), configured.encode()):
        raise SyncError(403, "Unknown consumer key")
    return CONSUMERS[0]


def _scope(consumer: dict) -> list[str]:
    return [a["id"] for a in auth.ashas_of(consumer["anm_id"])]


def _in(scope: list[str]) -> tuple[str, tuple]:
    return f"v.asha_id IN ({', '.join('?' * len(scope)) or 'NULL'})", tuple(scope)


def _cursor(row) -> str:
    return f"{row['synced_at']}|{row['id']}"


def changes(consumer: dict, since: str | None = None, limit: int = 50) -> dict:
    """{events, next}: visits synced after `since` ("<synced_at>|<id>"), oldest first.
    Two visits can share a second, so the id breaks ties: nothing is missed or repeated."""
    limit = max(1, min(int(limit), 100))
    names = {a["id"]: a["name"] for a in auth.ashas_of(consumer["anm_id"])}
    where, params = _in(list(names))
    after, after_params = "", ()
    if since:
        at, _, vid = since.partition("|")
        after, after_params = " AND (v.synced_at > ? OR (v.synced_at = ? AND v.id > ?))", (at, at, vid)
    with connect() as conn:
        rows = conn.execute(
            f"""SELECT v.*, b.data AS b_data FROM visits v JOIN beneficiaries b ON b.id = v.beneficiary_id
                WHERE {where}{after} ORDER BY v.synced_at, v.id LIMIT ?""",
            params + after_params + (limit,),
        ).fetchall()
        conn.execute("INSERT INTO feed_reads (consumer_id, at, visit_count) VALUES (?, ?, ?)", (consumer["id"], now(), len(rows)))
    events = [_event(consumer, r, names) for r in rows]
    return {"events": events, "next": events[-1]["cursor"] if events else since}


def _event(consumer: dict, row, names: dict) -> dict:
    data = json.loads(row["data"])
    mother = json.loads(row["b_data"])
    allowed = consumer["fields"].get(row["template_id"], [])
    values = data.get("values", {})
    return {
        "cursor": _cursor(row),
        "type": "visit.corrected" if data.get("corrects") else "visit.created",
        "visit": {
            "id": row["id"],
            "template_id": row["template_id"],
            "visit_day": row["visit_day"],
            "visit_date": row["visit_date"],
            "confirmed_at": row["confirmed_at"],
            "asha_id": row["asha_id"],
            "asha_name": names.get(row["asha_id"]),
            "corrects": data.get("corrects"),
            "danger_matches": [{"id": d.get("id"), "kind": d.get("kind")} for d in data.get("danger_matches", []) if isinstance(d, dict)],
            "values": {k: values[k] for k in allowed if k in values},
        },
        "beneficiary": {
            "id": row["beneficiary_id"],
            "mother_name": mother.get("mother_name"),
            "village": mother.get("village"),
            "birth_weight_g": mother.get("birth_weight_g"),
            "delivery_date": mother.get("delivery_date"),
        },
    }


def ack(consumer: dict, visit_id: str, status: str, reason: str | None = None) -> dict:
    """Store this system's answer for a visit (one per system; a new answer replaces the old)."""
    if status not in STATUSES:
        raise SyncError(422, f"status must be one of {', '.join(STATUSES)}")
    reason = str(reason or "").strip()[:120] or None
    scope = _scope(consumer)
    with connect() as conn:
        row = conn.execute("SELECT asha_id FROM visits WHERE id = ?", (visit_id,)).fetchone()
        if not row or row["asha_id"] not in scope:
            raise SyncError(404, "Unknown visit")
        at = now()
        conn.execute("DELETE FROM feed_acks WHERE visit_id = ? AND consumer_id = ?", (visit_id, consumer["id"]))
        conn.execute(
            "INSERT INTO feed_acks (visit_id, consumer_id, status, reason, at) VALUES (?, ?, ?, ?, ?)",
            (visit_id, consumer["id"], status, reason, at),
        )
    return {"visit_id": visit_id, "consumer": consumer["name"], "status": status, "reason": reason, "at": at}


def statuses(asha_id: str) -> list[dict]:
    """Every system's answer for this ASHA's visits (for her phone)."""
    names = {c["id"]: c["name"] for c in CONSUMERS}
    with connect() as conn:
        rows = conn.execute(
            "SELECT a.* FROM feed_acks a JOIN visits v ON v.id = a.visit_id WHERE v.asha_id = ? ORDER BY a.at",
            (asha_id,),
        ).fetchall()
    return [{"visit_id": r["visit_id"], "consumer": names.get(r["consumer_id"], r["consumer_id"]), "status": r["status"], "reason": r["reason"], "at": r["at"]} for r in rows]
