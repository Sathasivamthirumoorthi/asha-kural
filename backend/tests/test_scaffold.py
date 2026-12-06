from app.template import all_fields, load_template
from app.validation import validate_values


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["template"] == "hbnc_home_visit.v1"
    assert body["llm"]["reachable"] is False


def test_index_served(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "ASHA Kural" in r.text


def test_anm_routes_need_an_anm_login(client):
    assert client.get("/api/visits", headers={"Authorization": ""}).status_code == 401
    assert client.get("/api/visits").status_code == 403  # the client is logged in as an ASHA
    token = client.post("/api/login", json={"phone": "9000000100", "pin": "1234"}).json()["token"]
    assert client.get("/api/visits", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_template_keys_unique_and_rules_point_to_fields():
    t = load_template()
    keys = [f["key"] for s in t["sections"] for f in s["fields"]]
    assert len(keys) == len(set(keys))
    fields = all_fields()
    for rule in t["danger_rules"]:
        when = rule["when"]
        for key in when.get("fields", [when.get("field")]):
            assert key in fields, (rule["id"], key)


def test_validation_null_unknown_and_worker_only():
    assert validate_values({"baby_alive": None, "baby_kept_warm": "unknown"}) == {}
    assert "baby_weight_kg" in validate_values({"baby_weight_kg": 40})
    assert validate_values({"nope": 1}) == {"nope": "unknown field"}
    assert "baby_referred" in validate_values({"baby_referred": "yes"}, from_extraction=True)
    assert validate_values({"baby_referred": "yes"}) == {}
