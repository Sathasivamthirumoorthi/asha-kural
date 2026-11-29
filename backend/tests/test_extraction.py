import json

import httpx
import pytest

from app import extraction, llm


@pytest.fixture
def fake_llm(monkeypatch):
    """Replace the model with a canned answer; records what it was asked."""
    calls = {}

    def answer(payload: dict):
        async def chat_json(system, user, schema):
            calls["schema"] = schema
            calls["user"] = user
            return json.dumps(payload)

        monkeypatch.setattr(llm, "chat_json", chat_json)
        return calls

    return answer


def test_extract_checks_values_and_snippets(client, fake_llm):
    transcript = "எடை இரண்டரை கிலோ மஞ்சள் இல்லை"
    calls = fake_llm({
        "baby_weight_kg": {"value": 2.5, "snippet": "எடை இரண்டரை கிலோ"},
        "baby_jaundice": {"value": "no", "snippet": "மஞ்சள் இல்லை"},
        "baby_temp_f": {"value": 300, "snippet": "எடை"},          # out of range -> dropped
        "baby_bcg": {"value": "yes", "snippet": "BCG போட்டாச்சு"},  # snippet not in transcript
        "baby_referred": {"value": "yes", "snippet": "எடை"},        # worker-only: not in schema, dropped
        "made_up": {"value": "x", "snippet": "x"},
    })
    r = client.post("/api/extract", json={"section": "C", "transcript": transcript})
    assert r.status_code == 200
    body = r.json()
    assert body["values"]["baby_weight_kg"] == 2.5
    assert body["values"]["baby_jaundice"] == "no"
    assert body["values"]["baby_temp_f"] is None
    assert body["values"]["baby_bcg"] == "yes"
    assert "baby_bcg" in body["needs_review"]
    assert "baby_temp_f" in body["needs_review"]
    assert "baby_referred" not in body["values"]
    assert "made_up" not in body["values"]
    assert body["values"]["baby_eyes_pus"] is None  # not said -> null
    assert "baby_referred" not in calls["schema"]["properties"]


def test_section_d_is_never_sent_to_the_llm(client, fake_llm):
    fake_llm({"baby_referred": {"value": "yes", "snippet": "x"}})
    r = client.post("/api/extract", json={"section": "D", "transcript": "குழந்தையை அனுப்பியாச்சு"})
    assert r.status_code == 200
    assert r.json()["values"] == {}


def test_unknown_section_and_long_transcript(client):
    assert client.post("/api/extract", json={"section": "Z", "transcript": "x"}).status_code == 404
    assert client.post("/api/extract", json={"section": "C", "transcript": "x" * 5000}).status_code == 413


def test_llm_down_gives_503(client, monkeypatch):
    async def down(*a):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(llm, "chat_json", down)
    r = client.post("/api/extract", json={"section": "C", "transcript": "எடை 2.5"})
    assert r.status_code == 503


def test_prompt_lists_only_section_fields():
    fields = extraction.extractable_fields("A")
    prompt = extraction.build_user_prompt(fields, "test")
    assert "mother_meals_per_day" in prompt
    assert "baby_weight_kg" not in prompt


def test_card_section_for_new_birth(client, fake_llm):
    transcript = "அம்மா பெயர் கலா நேத்து வீட்டுல சுகப்பிரசவம் பெண் குழந்தை"
    calls = fake_llm({
        "mother_name": {"value": "கலா", "snippet": "அம்மா பெயர் கலா"},
        "delivery_date": {"value": "2026-11-28", "snippet": "நேத்து"},
        "delivery_place": {"value": "home", "snippet": "வீட்டுல"},
        "delivery_mode": {"value": "hospital", "snippet": "சுகப்பிரசவம்"},  # not a choice -> dropped
        "baby_sex": {"value": "female", "snippet": "பெண் குழந்தை"},
        "baby_weight_kg": {"value": 2.5, "snippet": "x"},                   # visit field, not on the card
    })
    r = client.post("/api/extract", json={"section": "card", "transcript": transcript, "today": "2026-11-29"})
    assert r.status_code == 200
    v = r.json()["values"]
    assert v["mother_name"] == "கலா" and v["delivery_date"] == "2026-11-28"
    assert v["delivery_place"] == "home" and v["baby_sex"] == "female"
    assert v["delivery_mode"] is None and "delivery_mode" in r.json()["needs_review"]
    assert "baby_weight_kg" not in v
    assert v["still_birth"] is None  # not said -> null, never "no"
    assert "Today is 2026-11-29." in calls["user"]
    assert calls["schema"]["properties"]["delivery_place"]["properties"]["value"]["enum"] == ["public", "private", "home", None]
    assert "asha_name" not in calls["schema"]["properties"]  # area fields carry over, never spoken


def test_card_today_must_be_a_date(client, fake_llm):
    fake_llm({})
    r = client.post("/api/extract", json={"section": "card", "transcript": "x", "today": "yesterday"})
    assert r.status_code == 422
