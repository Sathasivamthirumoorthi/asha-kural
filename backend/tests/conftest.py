import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    # Run the same tests on Postgres: set TEST_DATABASE_URL (e.g. a local postgres container).
    if os.environ.get("TEST_DATABASE_URL"):
        monkeypatch.setenv("DATABASE_URL", os.environ["TEST_DATABASE_URL"])
    monkeypatch.setenv("DEMO_ANM_PIN", "1234")
    monkeypatch.setenv("LLM_BASE_URL", "http://127.0.0.1:9")  # nothing listens: LLM unreachable
    from app.config import get_settings

    get_settings.cache_clear()
    from app import main
    from app.main import app

    main._hits.clear()  # rate limits are per process: start each test fresh
    main._pin_fails.clear()

    with TestClient(app) as c:
        if os.environ.get("TEST_DATABASE_URL"):
            from app import records

            records.reset_all()  # each test starts with empty tables
        yield c
    get_settings.cache_clear()
