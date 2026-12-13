"""Visit Feed: another system reads synced visits (own key, own area, allow-listed fields) and answers."""
import pytest

from test_sync import BID, anm, beneficiary, login, post_visit, visit

KEY = {"X-Consumer-Key": "test-consumer-key"}


@pytest.fixture
def feed_client(client, monkeypatch):
    monkeypatch.setenv("DEMO_CONSUMER_KEY", "test-consumer-key")
    from app.config import get_settings

    get_settings.cache_clear()
    client.post("/api/beneficiaries", json=beneficiary(village="Kilnallur Pudur"))
    yield client


def keys(n):
    return [f"{i:08d}-1111-4111-8111-111111111111" for i in range(1, n + 1)]


def test_feed_is_off_without_a_configured_key(client):
    assert client.get("/api/feed/visits", headers=KEY).status_code == 404


def test_feed_needs_the_right_key(feed_client):
    assert feed_client.get("/api/feed/visits").status_code == 401
    assert feed_client.get("/api/feed/visits", headers={"X-Consumer-Key": "wrong"}).status_code == 403
    assert feed_client.get("/api/feed/visits", headers=KEY).status_code == 200


def test_only_allow_listed_fields_leave(feed_client):
    v = visit()
    v["values"]["worker_notes"] = "private note"
    v["values"]["facilitator_name"] = "Someone"
    assert post_visit(feed_client, v).status_code == 201
    events = feed_client.get("/api/feed/visits", headers=KEY).json()["events"]
    assert len(events) == 1
    e = events[0]
    assert e["type"] == "visit.created"
    assert e["visit"]["values"]["baby_weight_kg"] == 1.7
    assert "worker_notes" not in e["visit"]["values"] and "facilitator_name" not in e["visit"]["values"]
    assert e["beneficiary"] == {"id": BID, "mother_name": "Meena", "village": "Kilnallur Pudur", "birth_weight_g": None, "delivery_date": "2026-11-22"}
    assert e["visit"]["asha_name"] == "Selvi"
    assert e["visit"]["danger_matches"] == [{"id": "baby_weight_very_low", "kind": "refer"}]


def test_other_area_is_never_seen(feed_client):
    # Malar (asha-3) belongs to ANM Sumathi, not the PHC Register's ANM.
    malar = login(feed_client, "9000000003", "1111")
    other = "b0000000-0000-4000-8000-000000000099"
    feed_client.post("/api/beneficiaries", json=beneficiary(id=other), headers=malar)
    feed_client.post("/api/visits", data={"visit": __import__("json").dumps(visit(beneficiary_id=other))}, headers=malar)
    assert feed_client.get("/api/feed/visits", headers=KEY).json()["events"] == []
    r = feed_client.post("/api/feed/acks", json={"visit_id": visit()["idempotency_key"], "status": "accepted"}, headers=KEY)
    assert r.status_code == 404


def test_cursor_never_misses_or_repeats(feed_client, monkeypatch):
    from app import records

    monkeypatch.setattr(records, "now", lambda: "2026-12-13T10:00:00+00:00")  # all three in the same second
    for k in keys(3):
        assert post_visit(feed_client, visit(key=k)).status_code == 201
    first = feed_client.get("/api/feed/visits", params={"limit": 2}, headers=KEY).json()
    second = feed_client.get("/api/feed/visits", params={"limit": 2, "since": first["next"]}, headers=KEY).json()
    seen = [e["visit"]["id"] for e in first["events"] + second["events"]]
    assert seen == keys(3)
    empty = feed_client.get("/api/feed/visits", params={"since": second["next"]}, headers=KEY).json()
    assert empty["events"] == [] and empty["next"] == second["next"]


def test_a_correction_is_its_own_event(feed_client):
    a, b = keys(2)
    post_visit(feed_client, visit(key=a))
    post_visit(feed_client, visit(key=b, corrects=a, confirmed_at="2026-11-28T11:00:00Z"))
    events = feed_client.get("/api/feed/visits", headers=KEY).json()["events"]
    assert [e["type"] for e in events] == ["visit.created", "visit.corrected"]
    assert events[1]["visit"]["corrects"] == a


def test_answer_is_stored_once_and_latest_wins(feed_client):
    vid = visit()["idempotency_key"]
    post_visit(feed_client, visit())
    r1 = feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "rejected", "reason": "Low weight: PHC needs a referral"}, headers=KEY)
    assert r1.status_code == 200 and r1.json()["consumer"] == "PHC Register"
    feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "accepted"}, headers=KEY)
    got = feed_client.get("/api/visits/status").json()
    assert len(got) == 1 and got[0]["status"] == "accepted" and got[0]["reason"] is None
    assert feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "maybe"}, headers=KEY).status_code == 422
    assert feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "accepted"}).status_code == 401


def test_asha_sees_only_her_own_answers(feed_client):
    vid = visit()["idempotency_key"]
    post_visit(feed_client, visit())
    feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "accepted"}, headers=KEY)
    valli = login(feed_client, "9000000002", "1111")
    assert feed_client.get("/api/visits/status", headers=valli).json() == []
    assert feed_client.get("/api/visits/status", headers=anm(feed_client)).status_code == 403


def test_demo_reset_clears_answers(feed_client):
    vid = visit()["idempotency_key"]
    post_visit(feed_client, visit())
    feed_client.post("/api/feed/acks", json={"visit_id": vid, "status": "accepted"}, headers=KEY)
    assert feed_client.post("/api/demo/reset", headers=anm(feed_client)).status_code == 200
    assert feed_client.get("/api/visits/status").json() == []
    assert feed_client.get("/api/feed/visits", headers=KEY).json()["events"] == []
