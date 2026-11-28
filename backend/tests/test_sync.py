"""Sync: idempotent uploads (no duplicates), order, server-side checks, ANM view."""
import json

PIN = {"X-ANM-PIN": "1234"}
BID = "b0000000-0000-4000-8000-000000000004"
PDF = b"%PDF-1.7\n% synthetic test\n%%EOF"


def beneficiary(**kw):
    return {"id": BID, "mother_name": "Meena", "delivery_date": "2026-11-22", "delivery_place": "private", "delivery_mode": "normal", "sync_status": "local", **kw}


def visit(key="11111111-1111-4111-8111-111111111111", day=7, **kw):
    v = {
        "idempotency_key": key, "beneficiary_id": BID, "template_id": "hbnc_home_visit", "template_version": 1,
        "visit_day": day, "visit_date": "2026-11-28", "confirmed_at": "2026-11-28T10:00:00Z", "worker_name": "Selvi",
        "values": {"baby_alive": "yes", "baby_weight_kg": 1.7, "baby_jaundice": "unknown", "baby_eyes_pus": None, "baby_referred": "yes"},
        "field_status": {"baby_weight_kg": "voice", "baby_referred": "manual"},
        "danger_matches": [{"id": "baby_weight_very_low", "kind": "refer", "page": 20, "text": "..."}],
        "danger_not_checked": ["baby_temp_f"], "sync_status": "local",
    }
    v.update(kw)
    return v


def post_visit(client, v, pdf=PDF):
    files = {"pdf": ("v.pdf", pdf, "application/pdf")} if pdf else None
    return client.post("/api/visits", data={"visit": json.dumps(v)}, files=files)


def test_beneficiary_is_idempotent(client):
    r1 = client.post("/api/beneficiaries", json=beneficiary())
    r2 = client.post("/api/beneficiaries", json=beneficiary(mother_name="Changed"))
    assert r1.status_code == 201 and r1.json()["created"] is True
    assert r2.status_code == 200 and r2.json()["created"] is False
    assert r2.json()["beneficiary"]["mother_name"] == "Meena"  # stored record, unchanged
    assert len(client.get("/api/beneficiaries", headers=PIN).json()) == 1


def test_visit_needs_beneficiary_first(client):
    r = post_visit(client, visit())
    assert r.status_code == 409


def test_visit_upload_twice_no_duplicate(client):
    client.post("/api/beneficiaries", json=beneficiary())
    r1 = post_visit(client, visit())
    r2 = post_visit(client, visit())  # retry after a lost response
    assert r1.status_code == 201 and r2.status_code == 200
    assert r2.json()["created"] is False
    listed = client.get("/api/visits", headers=PIN).json()
    assert len(listed) == 1
    v = listed[0]
    assert v["mother_name"] == "Meena" and v["has_pdf"] and v["visit_day"] == 7
    assert v["values"]["baby_jaundice"] == "unknown"  # "don't know" kept
    assert v["values"]["baby_eyes_pus"] is None  # not asked kept as null


def test_server_rejects_bad_values(client):
    client.post("/api/beneficiaries", json=beneficiary())
    bad_range = visit(values={"baby_weight_kg": 40})
    assert post_visit(client, bad_range).status_code == 422
    unknown_key = visit(values={"made_up": 1})
    assert post_visit(client, unknown_key).status_code == 422
    referral_from_voice = visit(field_status={"baby_referred": "voice"})
    assert post_visit(client, referral_from_voice).status_code == 422
    assert post_visit(client, visit(), pdf=b"not a pdf").status_code == 422
    assert client.get("/api/visits", headers=PIN).json() == []


def test_correction_is_a_new_visit_latest_wins(client):
    client.post("/api/beneficiaries", json=beneficiary())
    post_visit(client, visit())
    fix = visit(key="22222222-2222-4222-8222-222222222222", confirmed_at="2026-11-28T11:00:00Z", corrects="11111111-1111-4111-8111-111111111111")
    assert post_visit(client, fix).status_code == 201
    listed = client.get("/api/visits", headers=PIN).json()
    assert [(v["id"][:4], v["superseded"]) for v in listed] == [("2222", False), ("1111", True)]


def test_anm_pdf_and_verify(client):
    client.post("/api/beneficiaries", json=beneficiary())
    vid = post_visit(client, visit()).json()["visit"]["id"]
    assert client.get(f"/api/visits/{vid}/pdf").status_code == 401
    r = client.get(f"/api/visits/{vid}/pdf", headers=PIN)
    assert r.status_code == 200 and r.content == PDF
    assert client.post(f"/api/visits/{vid}/verify", json={"verified_by": "ANM Revathi"}).status_code == 401
    v = client.post(f"/api/visits/{vid}/verify", json={"verified_by": "ANM Revathi"}, headers=PIN).json()
    assert v["verified_by"] == "ANM Revathi" and v["verified_at"]
    again = client.post(f"/api/visits/{vid}/verify", json={"verified_by": "Someone else"}, headers=PIN).json()
    assert again["verified_by"] == "ANM Revathi"  # first verification is kept


def test_visit_without_pdf_and_demo_reset(client):
    client.post("/api/beneficiaries", json=beneficiary())
    vid = post_visit(client, visit(), pdf=None).json()["visit"]["id"]
    assert client.get(f"/api/visits/{vid}/pdf", headers=PIN).status_code == 404
    assert client.post("/api/demo/reset").status_code == 401
    assert client.post("/api/demo/reset", headers=PIN).status_code == 200
    assert client.get("/api/visits", headers=PIN).json() == []
