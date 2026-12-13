"""Sync: idempotent uploads (no duplicates), order, server-side checks, ANM view."""
import json

def login(client, phone, pin):
    r = client.post("/api/login", json={"phone": phone, "pin": pin}, headers={"Authorization": ""})
    return {"Authorization": "Bearer " + r.json()["token"]} if r.status_code == 200 else r


def anm(client):
    """ANM Jayanthi, the supervisor of the demo ASHA the tests upload as."""
    return login(client, "9000000100", "1234")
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
    assert len(client.get("/api/beneficiaries", headers=anm(client)).json()) == 1



def test_edited_card_replaces_the_stored_one(client):
    client.post("/api/beneficiaries", json=beneficiary(created_at="2026-11-22T08:00:00Z"))
    r = client.post("/api/beneficiaries", json=beneficiary(mother_name="Meena K", updated_at="2026-11-23T09:00:00Z"))
    assert r.status_code == 200 and r.json()["created"] is False
    assert r.json()["beneficiary"]["mother_name"] == "Meena K"
    assert r.json()["beneficiary"]["created_at"] == "2026-11-22T08:00:00Z"  # kept
    # A late retry of an older edit does not undo the newer one.
    old = client.post("/api/beneficiaries", json=beneficiary(mother_name="Old", updated_at="2026-11-23T08:00:00Z"))
    assert old.json()["beneficiary"]["mother_name"] == "Meena K"
    stored = client.get("/api/beneficiaries", headers=anm(client)).json()
    assert len(stored) == 1 and stored[0]["mother_name"] == "Meena K"

def test_visit_needs_beneficiary_first(client):
    r = post_visit(client, visit())
    assert r.status_code == 409


def test_visit_upload_twice_no_duplicate(client):
    client.post("/api/beneficiaries", json=beneficiary())
    r1 = post_visit(client, visit())
    r2 = post_visit(client, visit())  # retry after a lost response
    assert r1.status_code == 201 and r2.status_code == 200
    assert r2.json()["created"] is False
    listed = client.get("/api/visits", headers=anm(client)).json()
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
    assert client.get("/api/visits", headers=anm(client)).json() == []


def test_correction_is_a_new_visit_latest_wins(client):
    client.post("/api/beneficiaries", json=beneficiary())
    post_visit(client, visit())
    fix = visit(key="22222222-2222-4222-8222-222222222222", confirmed_at="2026-11-28T11:00:00Z", corrects="11111111-1111-4111-8111-111111111111")
    assert post_visit(client, fix).status_code == 201
    listed = client.get("/api/visits", headers=anm(client)).json()
    assert [(v["id"][:4], v["superseded"]) for v in listed] == [("2222", False), ("1111", True)]


def test_anm_pdf_and_verify(client):
    client.post("/api/beneficiaries", json=beneficiary())
    vid = post_visit(client, visit()).json()["visit"]["id"]
    assert client.get(f"/api/visits/{vid}/pdf").status_code == 403  # an ASHA login is not an ANM
    r = client.get(f"/api/visits/{vid}/pdf", headers=anm(client))
    assert r.status_code == 200 and r.content == PDF
    assert client.post(f"/api/visits/{vid}/verify", headers={"Authorization": ""}).status_code == 401
    v = client.post(f"/api/visits/{vid}/verify", json={"verified_by": "ANM Revathi"}, headers=anm(client)).json()
    assert v["verified_by"] == "ANM Jayanthi" and v["verified_at"]
    again = client.post(f"/api/visits/{vid}/verify", json={"verified_by": "Someone else"}, headers=anm(client)).json()
    assert again["verified_by"] == "ANM Jayanthi"  # first verification is kept


def test_visit_without_pdf_and_demo_reset(client):
    client.post("/api/beneficiaries", json=beneficiary())
    vid = post_visit(client, visit(), pdf=None).json()["visit"]["id"]
    assert client.get(f"/api/visits/{vid}/pdf", headers=anm(client)).status_code == 404
    assert client.post("/api/demo/reset").status_code == 403
    assert client.post("/api/demo/reset", headers=anm(client)).status_code == 200
    assert client.get("/api/visits", headers=anm(client)).json() == []


def test_wrong_pins_lock_the_account_for_a_minute(client):
    for _ in range(5):
        assert login(client, "9000000100", "0000").status_code == 401
    assert login(client, "9000000100", "0000").status_code == 429
    assert login(client, "9000000100", "1234").status_code == 429  # guessing the right one now does not help
    assert isinstance(login(client, "9000000002", "1111"), dict)  # other accounts still log in


def test_login_returns_user_and_rejects_forged_tokens(client):
    r = client.post("/api/login", json={"phone": "90000 00001", "pin": "1111"}, headers={"Authorization": ""})
    assert r.status_code == 200 and r.json()["user"]["name"] == "Selvi" and r.json()["user"]["anm_id"] == "anm-1"
    assert "pin_hash" not in r.json()["user"]
    token = r.json()["token"]
    forged = token.replace(token.split(".")[0], token.split(".")[0][:-2] + "AA")
    assert client.post("/api/beneficiaries", json=beneficiary(), headers={"Authorization": f"Bearer {forged}"}).status_code == 401
    assert client.post("/api/beneficiaries", json=beneficiary(), headers={"Authorization": ""}).status_code == 401
    accounts = client.get("/api/demo/accounts").json()
    assert {a["phone"] for a in accounts} >= {"9000000001", "9000000100"} and all(a["pin"] == ("1234" if a["role"] == "anm" else "1111") for a in accounts)


def test_each_anm_sees_only_her_ashas(client):
    client.post("/api/beneficiaries", json=beneficiary())
    vid = post_visit(client, visit()).json()["visit"]["id"]
    sumathi = login(client, "9000000200", "1234")  # supervises Malar only
    assert client.get("/api/visits", headers=sumathi).json() == []
    assert client.get("/api/beneficiaries", headers=sumathi).json() == []
    assert client.get(f"/api/visits/{vid}/pdf", headers=sumathi).status_code == 404
    assert client.post(f"/api/visits/{vid}/verify", headers=sumathi).status_code == 404
    client.post("/api/demo/reset", headers=sumathi)  # her reset leaves Jayanthi's data alone
    listed = client.get("/api/visits", headers=anm(client)).json()
    assert len(listed) == 1 and listed[0]["asha_name"] == "Selvi"
    assert [a["name"] for a in client.get("/api/team", headers=anm(client)).json()] == ["Selvi", "Valli"]


def test_an_asha_cannot_overwrite_another_ashas_records(client):
    client.post("/api/beneficiaries", json=beneficiary())
    valli = login(client, "9000000002", "1111")
    edited = beneficiary(mother_name="Changed", updated_at="2099-01-01T00:00:00Z")
    assert client.post("/api/beneficiaries", json=edited, headers=valli).status_code == 403
    r = client.post("/api/visits", data={"visit": json.dumps(visit())}, headers=valli)
    assert r.status_code == 403


def test_duplicate_insert_race_returns_stored_record(client, monkeypatch):
    """A retry racing the first upload: the second INSERT hits the primary key; answer 200, not 500."""
    from app import records

    client.post("/api/beneficiaries", json=beneficiary())
    assert post_visit(client, visit()).status_code == 201
    real_connect = records.connect
    calls = {"n": 0}

    class Racing:
        """First call: pretend the row is not there yet (the race), so the INSERT collides."""
        def __init__(self, conn):
            self.conn = conn

        def execute(self, sql, params=()):
            if sql.lstrip().startswith("SELECT") and calls["n"] == 1:
                class Empty:
                    def fetchone(self):
                        return None
                calls["n"] += 1
                return Empty()
            return self.conn.execute(sql, params)

    from contextlib import contextmanager

    @contextmanager
    def racing_connect():
        calls["n"] += 1
        with real_connect() as conn:
            yield Racing(conn) if calls["n"] == 1 else conn

    monkeypatch.setattr(records, "connect", racing_connect)
    r = post_visit(client, visit())
    assert r.status_code == 200 and r.json()["created"] is False
    monkeypatch.setattr(records, "connect", real_connect)
    assert len(client.get("/api/visits", headers=anm(client)).json()) == 1


def test_pregnancy_card_and_anc_visit_sync(client):
    """The ANC form: a pregnancy card (LMP, no delivery date) and an ANC check-up with its own fields."""
    preg = {"id": "b0000000-0000-4000-8000-000000000101", "program": "anc_home_visit", "mother_name": "Deepa",
            "lmp_date": "2026-10-01", "edd": "2027-07-08", "gravida": "g1", "age_years": 21}
    assert client.post("/api/beneficiaries", json=preg).status_code == 201
    no_lmp = {**preg, "id": "b0000000-0000-4000-8000-000000000102", "lmp_date": None}
    assert client.post("/api/beneficiaries", json=no_lmp).status_code == 422
    anc = visit(key="33333333-3333-4333-8333-333333333333", day=1, beneficiary_id=preg["id"], template_id="anc_home_visit",
                values={"bleeding": "no", "bp_systolic": 150, "bp_diastolic": 96, "td_dose": "td1", "hb_g_dl": 10.5},
                field_status={}, danger_matches=[{"id": "anc_bp_high_systolic", "kind": "refer", "page": None, "text": "..."}])
    r = post_visit(client, anc)
    assert r.status_code == 201, r.text
    listed = client.get("/api/visits", headers=anm(client)).json()
    assert listed[0]["template_id"] == "anc_home_visit" and listed[0]["mother_name"] == "Deepa"
    # HBNC fields are not ANC fields, and an unknown form is refused.
    wrong = visit(key="44444444-4444-4444-8444-444444444444", day=2, beneficiary_id=preg["id"], template_id="anc_home_visit")
    assert post_visit(client, wrong).status_code == 422
    unknown = visit(key="55555555-5555-4555-8555-555555555555", day=2, beneficiary_id=preg["id"], template_id="no_such_form", values={})
    assert post_visit(client, unknown).status_code == 422


def test_anc_choice_values_are_checked(client):
    preg = {"id": "b0000000-0000-4000-8000-000000000103", "program": "anc_home_visit", "mother_name": "Saranya", "lmp_date": "2026-05-01"}
    client.post("/api/beneficiaries", json=preg)
    bad = visit(key="66666666-6666-4666-8666-666666666666", day=3, beneficiary_id=preg["id"], template_id="anc_home_visit",
                values={"td_dose": "td9"}, field_status={}, danger_matches=[])
    assert post_visit(client, bad).status_code == 422


def test_proof_of_visit_is_stored_and_checked(client):
    """Proof of visit: time and place travel with the visit; the ANM gets them, and her list of mothers names the ASHA."""
    client.post("/api/beneficiaries", json=beneficiary())
    proof = {"at": "2026-12-09T05:12:00.000Z", "place": "gps", "lat": 11.0168, "lon": 76.9558, "accuracy_m": 18}
    assert post_visit(client, visit(proof=proof)).status_code == 201
    no_place = visit(key="77777777-7777-4777-8777-777777777777", day=14, proof={"at": "2026-12-09T06:00:00Z", "place": "denied"})
    assert post_visit(client, no_place).status_code == 201
    listed = {v["visit_day"]: v for v in client.get("/api/visits", headers=anm(client)).json()}
    assert listed[7]["proof"]["lat"] == 11.0168 and listed[7]["proof"]["accuracy_m"] == 18
    assert listed[14]["proof"]["place"] == "denied"
    assert client.get("/api/beneficiaries", headers=anm(client)).json()[0]["asha_id"] == "asha-1"
    # A "gps" place without coordinates, or coordinates off the globe, are refused.
    for bad in ({"at": "x", "place": "gps"}, {"at": "x", "place": "gps", "lat": 95, "lon": 10}, {"at": "x", "place": "moon"}):
        assert post_visit(client, visit(key="88888888-8888-4888-8888-888888888888", day=21, proof=bad)).status_code == 422
