"""SQLite storage in DATA_DIR. Filled PDFs live in DATA_DIR/pdfs."""
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .config import get_settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS beneficiaries (
    id          TEXT PRIMARY KEY,          -- UUID made on the phone
    data        TEXT NOT NULL,             -- JSON (Annexure 1a card fields)
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS visits (
    id              TEXT PRIMARY KEY,      -- idempotency key from the phone
    beneficiary_id  TEXT NOT NULL REFERENCES beneficiaries(id),
    template_id     TEXT NOT NULL,
    template_version INTEGER NOT NULL,
    visit_day       INTEGER NOT NULL,
    visit_date      TEXT NOT NULL,
    data            TEXT NOT NULL,         -- JSON: values, field_status, danger, counselling, capture
    confirmed_at    TEXT NOT NULL,
    pdf_path        TEXT,
    synced_at       TEXT NOT NULL,
    verified_by     TEXT,
    verified_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_visits_beneficiary ON visits(beneficiary_id, visit_day);
"""


def db_path() -> Path:
    return get_settings().data_dir / "asha_saathi.sqlite"


def init_db() -> None:
    data_dir = get_settings().data_dir
    (data_dir / "pdfs").mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)


@contextmanager
def connect():
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
