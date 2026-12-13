"""Server storage for synced beneficiaries and visits (SQLite locally, Postgres on Render; PDFs in the DB).

Sync rules:
- The phone makes every id (UUID). Writes are idempotent: the same id again returns the stored
  record and never creates a duplicate.
- A visit needs its beneficiary first (409 otherwise; the phone syncs beneficiaries first).
- Values are validated again here (same rules as the phone). Unknown keys are rejected, and a
  worker-only field (Section D) may never carry a value that came from voice extraction.
- A confirmed visit is never changed. A correction is a new visit for the same day; the latest wins.
- Every record belongs to the ASHA who uploaded it (asha_id from her login). Another ASHA cannot
  overwrite it; an ANM reads only her own ASHAs' records (`scope` = their ids).
"""
import json
import sqlite3
from datetime import UTC, datetime

from .db import connect
from .models import Beneficiary, Visit
from .template import TEMPLATE_FILES, all_fields
from .validation import validate_values


class SyncError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _is_duplicate(e: Exception) -> bool:
    """Two uploads of the same record at once (a retry racing the first try): the loser's INSERT
    hits the primary key. That is not an error: the record is stored, so answer with it."""
    if isinstance(e, sqlite3.IntegrityError):
        return "UNIQUE" in str(e) or "PRIMARY KEY" in str(e)
    return type(e).__name__ == "UniqueViolation"  # psycopg.errors.UniqueViolation (Postgres)


def _once_more_on_duplicate(fn):
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as e:
            if not _is_duplicate(e):
                raise
            return fn(*args, **kwargs)  # now finds the stored row and returns (record, False)

    wrapper.__name__, wrapper.__doc__ = fn.__name__, fn.__doc__
    return wrapper


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


# ---------------------------------------------------------------- beneficiaries

@_once_more_on_duplicate
def upsert_beneficiary(b: Beneficiary, asha_id: str) -> tuple[dict, bool]:
    """Returns (record, created). Same id again = the stored record, unchanged, unless the phone
    edited the card since (a newer updated_at): then the card is replaced, keeping created_at."""
    with connect() as conn:
        row = conn.execute("SELECT data, asha_id FROM beneficiaries WHERE id = ?", (b.id,)).fetchone()
        if row:
            _check_owner(conn, "beneficiaries", b.id, row["asha_id"], asha_id)
            stored = json.loads(row["data"])
            if b.updated_at and b.updated_at > (stored.get("updated_at") or ""):
                data = {**b.model_dump(), "created_at": stored.get("created_at")}
                conn.execute("UPDATE beneficiaries SET data = ? WHERE id = ?", (json.dumps(data, ensure_ascii=False), b.id))
                return data, False
            return stored, False
        data = b.model_dump()
        data["created_at"] = data.get("created_at") or now()
        conn.execute("INSERT INTO beneficiaries (id, data, created_at, asha_id) VALUES (?, ?, ?, ?)", (b.id, json.dumps(data, ensure_ascii=False), data["created_at"], asha_id))
        return data, True


def _check_owner(conn, table: str, record_id: str, owner: str | None, asha_id: str) -> None:
    """Records are the uploading ASHA's. One from before logins (no owner) becomes hers."""
    if owner is None:
        conn.execute(f"UPDATE {table} SET asha_id = ? WHERE id = ?", (asha_id, record_id))
    elif owner != asha_id:
        raise SyncError(403, "This record belongs to another ASHA")


def _in(scope: list[str]) -> tuple[str, tuple]:
    """SQL `asha_id IN (...)` for an ANM's ASHAs (never empty SQL)."""
    return f"asha_id IN ({', '.join('?' * len(scope)) or 'NULL'})", tuple(scope)


def list_beneficiaries(scope: list[str]) -> list[dict]:
    where, params = _in(scope)
    with connect() as conn:
        return [{**json.loads(r["data"]), "asha_id": r["asha_id"]} for r in conn.execute(f"SELECT data, asha_id FROM beneficiaries WHERE {where} ORDER BY created_at", params)]


# ---------------------------------------------------------------- visits

def check_visit(raw: dict) -> Visit:
    try:
        v = Visit.model_validate(raw)
    except ValueError as e:
        raise SyncError(422, f"Invalid visit: {e}") from None
    if v.template_id not in TEMPLATE_FILES:
        raise SyncError(422, f"Unknown form template {v.template_id}")
    errors = validate_values(v.values, template_id=v.template_id)
    if errors:
        raise SyncError(422, f"Invalid values: {errors}")
    fields = all_fields(v.template_id)
    for key, status in v.field_status.items():
        f = fields.get(key)
        if f and f.get("worker_only") and str(status).startswith("voice") and v.values.get(key) is not None:
            raise SyncError(422, f"Worker-only field {key} cannot come from voice")
    return v


@_once_more_on_duplicate
def save_visit(raw: dict, pdf: bytes | None, asha_id: str) -> tuple[dict, bool]:
    """Returns (summary, created). Same idempotency_key again = stored record, no duplicate."""
    v = check_visit(raw)
    with connect() as conn:
        row = conn.execute("SELECT * FROM visits WHERE id = ?", (v.idempotency_key,)).fetchone()
        if row:
            _check_owner(conn, "visits", row["id"], row["asha_id"], asha_id)
            return summary(row), False
        mother = conn.execute("SELECT asha_id FROM beneficiaries WHERE id = ?", (v.beneficiary_id,)).fetchone()
        if not mother:
            raise SyncError(409, "Unknown beneficiary: sync the beneficiary first")
        if mother["asha_id"] not in (None, asha_id):
            raise SyncError(403, "This mother belongs to another ASHA")
        data = {k: val for k, val in raw.items() if k not in ("sync_status", "synced_at")}
        conn.execute(
            """INSERT INTO visits (id, beneficiary_id, template_id, template_version, visit_day, visit_date,
               data, confirmed_at, pdf_path, synced_at, asha_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (v.idempotency_key, v.beneficiary_id, v.template_id, v.template_version, v.visit_day, v.visit_date,
             json.dumps(data, ensure_ascii=False), v.confirmed_at, "db" if pdf else None, now(), asha_id),
        )
        if pdf:
            # In the database, not on disk: free hosts wipe their disk on every restart.
            conn.execute("INSERT INTO visit_pdfs (id, data) VALUES (?, ?)", (v.idempotency_key, pdf))
        return summary(conn.execute("SELECT * FROM visits WHERE id = ?", (v.idempotency_key,)).fetchone()), True


def summary(row) -> dict:
    data = json.loads(row["data"])
    return {
        "id": row["id"],
        "beneficiary_id": row["beneficiary_id"],
        "asha_id": row["asha_id"],
        "template_id": row["template_id"],
        "visit_day": row["visit_day"],
        "visit_date": row["visit_date"],
        "confirmed_at": row["confirmed_at"],
        "synced_at": row["synced_at"],
        "has_pdf": bool(row["pdf_path"]),
        "verified_by": row["verified_by"],
        "verified_at": row["verified_at"],
        "worker_name": data.get("worker_name"),
        "corrects": data.get("corrects"),
        "danger_matches": data.get("danger_matches", []),
        "danger_not_checked": len(data.get("danger_not_checked", [])),
        "values": data.get("values", {}),
        "proof": data.get("proof"),
    }


def list_visits(scope: list[str]) -> list[dict]:
    """Visits of these ASHAs with the mother's name; newest first. `superseded` = a later correction exists."""
    where, params = _in(scope)
    with connect() as conn:
        rows = conn.execute(f"SELECT * FROM visits WHERE {where} ORDER BY confirmed_at DESC", params).fetchall()
        names = {r["id"]: json.loads(r["data"]).get("mother_name") for r in conn.execute(f"SELECT id, data FROM beneficiaries WHERE {where}", params)}
    out = []
    latest: dict[tuple, str] = {}
    for r in rows:  # newest first: the first one seen per (baby, day) is the one that counts
        s = summary(r)
        key = (s["beneficiary_id"], s["visit_day"])
        s["superseded"] = key in latest
        latest.setdefault(key, s["id"])
        s["mother_name"] = names.get(s["beneficiary_id"])
        out.append(s)
    return out


def _scoped_visit(conn, visit_id: str, scope: list[str]):
    """The visit if it is one of these ASHAs' (else 404: another ANM's visit does not exist for her)."""
    row = conn.execute("SELECT * FROM visits WHERE id = ?", (visit_id,)).fetchone()
    return row if row and row["asha_id"] in scope else None


def pdf_bytes(visit_id: str, scope: list[str]) -> bytes:
    with connect() as conn:
        if not _scoped_visit(conn, visit_id, scope):
            raise SyncError(404, "Unknown visit")
        row = conn.execute("SELECT data FROM visit_pdfs WHERE id = ?", (visit_id,)).fetchone()
    if not row:
        raise SyncError(404, "No PDF for this visit")
    return bytes(row["data"])


def verify(visit_id: str, verified_by: str, scope: list[str]) -> dict:
    with connect() as conn:
        row = _scoped_visit(conn, visit_id, scope)
        if not row:
            raise SyncError(404, "Unknown visit")
        if not row["verified_at"]:  # verifying twice keeps the first verification
            conn.execute("UPDATE visits SET verified_by = ?, verified_at = ? WHERE id = ?", (verified_by[:60], now(), visit_id))
        return summary(conn.execute("SELECT * FROM visits WHERE id = ?", (visit_id,)).fetchone())


def reset_scope(scope: list[str]) -> None:
    """Demo reset by an ANM: delete her ASHAs' synced data and PDFs (synthetic data only)."""
    where, params = _in(scope)
    with connect() as conn:
        conn.execute(f"DELETE FROM feed_acks WHERE visit_id IN (SELECT id FROM visits WHERE {where})", params)
        conn.execute(f"DELETE FROM visit_pdfs WHERE id IN (SELECT id FROM visits WHERE {where})", params)
        conn.execute(f"DELETE FROM visits WHERE {where}", params)
        conn.execute(f"DELETE FROM beneficiaries WHERE {where}", params)


def reset_all() -> None:
    """Delete all synced data and PDFs (tests)."""
    with connect() as conn:
        conn.execute("DELETE FROM feed_acks")
        conn.execute("DELETE FROM feed_reads")
        conn.execute("DELETE FROM visit_pdfs")
        conn.execute("DELETE FROM visits")
        conn.execute("DELETE FROM beneficiaries")
