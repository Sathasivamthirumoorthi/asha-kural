"""Storage: SQLite in DATA_DIR (local / Docker volume) or Postgres when DATABASE_URL is set (Render).

Free hosts like Render have no permanent disk, so everything that must survive a restart, including
the filled PDFs, lives in the database. The same SQL runs on both: queries use `?` placeholders and
are converted for Postgres here; rows support row["column"] on both.
"""
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .config import get_settings

TABLES = [
    """CREATE TABLE IF NOT EXISTS beneficiaries (
        id          TEXT PRIMARY KEY,          -- UUID made on the phone
        data        TEXT NOT NULL,             -- JSON (Annexure 1a card fields)
        created_at  TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS visits (
        id              TEXT PRIMARY KEY,      -- idempotency key from the phone
        beneficiary_id  TEXT NOT NULL REFERENCES beneficiaries(id),
        template_id     TEXT NOT NULL,
        template_version INTEGER NOT NULL,
        visit_day       INTEGER NOT NULL,
        visit_date      TEXT NOT NULL,
        data            TEXT NOT NULL,         -- JSON: values, field_status, danger, counselling, capture
        confirmed_at    TEXT NOT NULL,
        pdf_path        TEXT,                  -- "db" when the filled PDF is stored in visit_pdfs
        synced_at       TEXT NOT NULL,
        verified_by     TEXT,
        verified_at     TEXT
    )""",
    "CREATE INDEX IF NOT EXISTS idx_visits_beneficiary ON visits(beneficiary_id, visit_day)",
    """CREATE TABLE IF NOT EXISTS visit_pdfs (
        id    TEXT PRIMARY KEY REFERENCES visits(id),
        data  {blob} NOT NULL
    )""",
]


def is_postgres() -> bool:
    return bool(get_settings().database_url)


def db_path() -> Path:
    return get_settings().data_dir / "asha_saathi.sqlite"


class _PgConn:
    """Tiny adapter so records.py can use the same `?` SQL on Postgres."""

    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql: str, params=()):
        return self._conn.execute(sql.replace("?", "%s"), params)


def init_db() -> None:
    if not is_postgres():
        get_settings().data_dir.mkdir(parents=True, exist_ok=True)
    blob = "BYTEA" if is_postgres() else "BLOB"
    with connect() as conn:
        for stmt in TABLES:
            conn.execute(stmt.replace("{blob}", blob))


@contextmanager
def connect():
    if is_postgres():
        import psycopg  # only needed when DATABASE_URL is set
        from psycopg.rows import dict_row

        with psycopg.connect(get_settings().database_url, row_factory=dict_row) as conn:
            yield _PgConn(conn)  # commits on success, rolls back on error
        return
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
