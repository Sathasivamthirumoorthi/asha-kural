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
    monkeypatch.setenv("DEMO_ASHA_PIN", "1111")
    monkeypatch.setenv("LLM_BASE_URL", "http://127.0.0.1:9")  # nothing listens: LLM unreachable
    from app.config import get_settings

    get_settings.cache_clear()
    from app import main
    from app.main import app

    main._hits.clear()  # rate limits are per process: start each test fresh
    from app import auth

    auth._fails.clear()

    with TestClient(app) as c:
        if os.environ.get("TEST_DATABASE_URL"):
            from app import records

            records.reset_all()  # each test starts with empty tables
        # Sync tests upload as the demo ASHA Selvi (asha-1, supervised by ANM Jayanthi).
        c.headers["Authorization"] = "Bearer " + c.post("/api/login", json={"phone": "9000000001", "pin": "1111"}).json()["token"]
        yield c
    get_settings.cache_clear()
