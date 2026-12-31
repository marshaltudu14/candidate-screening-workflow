import csv
import io
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from conftest import EMAIL, PASSWORD, opening_input, resume
from sqlalchemy import select
from test_call_rules import REQUEST, sarvam

from app import retention
from app.calling import simulator
from app.calling.provider import NotSent
from app.db import session_factory
from app.intake import storage
from app.models import Call, Candidate, ResumeFile

OLD = datetime.now(UTC) - timedelta(days=200)


def age(**only) -> None:
    with session_factory()() as db:
        for candidate in db.scalars(select(Candidate).filter_by(**only)):
            candidate.updated_at = OLD
        db.commit()


def purge() -> int:
    with session_factory()() as db:
        done = retention.purge(db)
        db.commit()
        return done


def set_rules(flow, **changes) -> None:
    rules = flow.client.get("/api/settings").json()
    assert flow.client.put("/api/settings", json={**rules, **changes}).status_code == 200


def test_old_resume_and_transcript_are_purged_and_the_result_kept(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Asha Verma", 1))
    flow.run()
    with session_factory()() as db:
        key = db.scalar(select(ResumeFile.storage_key))
    assert purge() == 0  # recent
    age()
    assert purge() == 1 and purge() == 0
    person = flow.person()
    assert not storage.path(key).exists() and not person["has_resume"]
    assert person["state"] == "shortlisted" and person["answers"] and person["calls"][0]["summary"]
    assert person["calls"][0]["transcript"] == []
    assert all(row["evidence"] is None for row in person["criteria"] if row["kind"] in ("must", "good"))
    with session_factory()() as db:
        assert db.scalar(select(Candidate.resume_text)) is None
        assert db.scalar(select(Candidate.chunks)) == []


def test_purged_candidates_are_not_screened_again_and_the_file_can_come_back(flow):
    opening = flow.opening(calling=False)
    data = resume("Asha Verma", 1)
    flow.upload(opening, data)
    age()
    assert purge() == 1
    new = opening_input(must_have=[{"term": "Kafka", "aliases": []}])
    flow.client.put(f"/api/openings/{opening['id']}", json={**new, "version": opening["version"]})
    assert flow.person()["group"] == "matched"
    again = flow.upload(opening, data)
    assert again["files"][0]["status"] == "waiting" and flow.person()["has_resume"]


@pytest.mark.parametrize("suffix,calling_rounds", [(1, 0), (11, 3)])
def test_queued_and_calling_are_never_purged(flow, suffix, calling_rounds):
    flow.upload(flow.opening(), resume("Asha Verma", suffix))
    flow.run(calling_rounds)
    assert flow.person()["state"] in ("queued", "calling")
    age()
    assert purge() == 0 and flow.person()["has_resume"]


def test_retention_zero_keeps_and_the_setting_is_bounded(flow):
    assert flow.client.get("/api/settings").json()["retention_days"] == 180
    rules = flow.client.get("/api/settings").json()
    bad = flow.client.put("/api/settings", json={**rules, "retention_days": 3651})
    assert bad.status_code == 422
    set_rules(flow, retention_days=0)
    flow.upload(flow.opening(calling=False), resume("Asha Verma", 1))
    age()
    assert purge() == 0


NEW_USER = {"name": "Ravi", "email": "Ravi@Example.com", "password": "ten-chars-or-more"}


def login(client, email, password) -> int:
    return client.post("/api/auth/login", json={"email": email, "password": password}).status_code


def test_add_list_and_remove_a_recruiter(client):
    from fastapi.testclient import TestClient

    made = client.post("/api/users", json=NEW_USER)
    assert made.status_code == 201 and made.json()["email"] == "ravi@example.com"
    items = client.get("/api/users").json()["items"]
    assert [u["name"] for u in items] == ["Asha", "Ravi"]
    assert set(items[0]) == {"id", "name", "email", "created_at"}
    with TestClient(client.app, headers={"X-Requested-With": "web"}) as other:
        assert login(other, "ravi@example.com", NEW_USER["password"]) == 200
        assert client.delete(f"/api/users/{made.json()['id']}").json() == {}
        assert other.get("/api/auth/me").status_code == 401  # session ended
        assert login(other, "ravi@example.com", NEW_USER["password"]) == 401
    assert len(client.get("/api/users").json()["items"]) == 1
    assert client.post("/api/users", json=NEW_USER).status_code == 201  # may be added back


def test_user_rules(client):
    short = client.post("/api/users", json={**NEW_USER, "password": "123456789"})
    assert short.status_code == 422 and "password" in short.json()["error"]["fields"]
    bad = client.post("/api/users", json={**NEW_USER, "email": "not-an-email"})
    assert "email" in bad.json()["error"]["fields"]
    taken = client.post("/api/users", json={**NEW_USER, "email": EMAIL.upper()})
    assert taken.status_code == 422 and "email" in taken.json()["error"]["fields"]
    me = client.get("/api/auth/me").json()["id"]
    refused = client.delete(f"/api/users/{me}")
    assert refused.status_code == 409 and refused.json()["error"]["code"] == "not_allowed"
    assert login(client, EMAIL, PASSWORD) == 200


def test_a_removed_seed_account_does_not_come_back(client):
    from app import seed

    made = client.post("/api/users", json=NEW_USER).json()
    client.delete(f"/api/users/{made['id']}")
    with session_factory()() as db:
        assert seed.seed_users(db, "ravi@example.com:Ravi:another-password") == 0


def waiting(flow, opening=None) -> str | None:
    params = {"opening_id": opening["id"]} if opening else {}
    person = flow.people(**params)[0]
    assert flow.person(person["id"])["waiting_reason"] == person["waiting_reason"]
    return person["waiting_reason"]


def test_why_a_queued_candidate_waits(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Asha Verma", 3))
    assert waiting(flow) is None  # next in line
    flow.client.post("/api/pause", json={"paused": True})
    assert waiting(flow) == "Calling is paused."
    flow.client.post("/api/pause", json={"paused": False})
    flow.run()
    assert waiting(flow).startswith("Next try ")
    second = flow.opening(title="Second")
    flow.upload(second, resume("Asha Verma", 3))
    assert waiting(flow, second).startswith("This number was already called today. Next calls ")


def test_called_today_says_the_next_calling_day_and_start(flow, monkeypatch):
    from app import clock
    from app.settings import Settings

    monkeypatch.setattr("app.clock.get_settings", lambda: Settings(sim_always_open=False))
    now = datetime.now(UTC).astimezone(clock.IST)
    today = now.isoweekday()
    # Open all day today and the day after tomorrow; tomorrow is not a calling day.
    with session_factory()() as db:  # wider than the screen allows, so the test runs at any hour
        rules = clock.app_settings(db)
        rules.window_start, rules.window_end, rules.days = "00:00", "23:59", [today, (today + 1) % 7 + 1]
        db.commit()
    flow.upload(flow.opening(), resume("Asha Verma", 3))
    flow.run()
    second = flow.opening(title="Second")
    flow.upload(second, resume("Asha Verma", 3))
    day = now + timedelta(days=2)
    assert waiting(flow, second) == (
        f"This number was already called today. Next calls {day:%a} {day.day} {day:%b}, 00:00."
    )


def test_why_waiting_no_free_line(flow):
    set_rules(flow, max_parallel=1)
    flow.upload(flow.opening(), resume("Person One", 11), resume("Person Two", 12))
    flow.dial(post=lambda body: None)
    queued = flow.people(state="queued")[0]
    assert queued["waiting_reason"] == "Waiting for a free line."


def test_why_waiting_outside_hours(flow, monkeypatch):
    from app.settings import Settings

    monkeypatch.setattr("app.clock.get_settings", lambda: Settings(sim_always_open=False))
    today = datetime.now(UTC).astimezone(__import__("app.clock").clock.IST).isoweekday()
    set_rules(flow, days=[today % 7 + 1])  # only tomorrow
    flow.upload(flow.opening(), resume("Asha Verma", 1))
    assert waiting(flow).startswith("Outside calling hours. Next calls ")


def test_has_call_and_who_opted_out(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 8))
    assert (flow.people()[0]["has_call"], flow.people()[0]["opted_out_by"]) == (False, None)
    flow.run()
    assert (flow.people()[0]["has_call"], flow.people()[0]["opted_out_by"]) == (True, "candidate")
    assert flow.person()["opted_out_by"] == "candidate"


def test_opted_out_by_recruiter(flow):
    flow.upload(flow.opening(calling=False), resume("Asha Verma", 1))
    assert flow.act(flow.person(), "do_not_call").json()["opted_out_by"] == "recruiter"


def test_activity_names_the_candidate_and_uploads_mark_deleted(flow):
    opening = flow.opening(calling=False)
    data = resume("Asha Verma", 1)
    flow.upload(opening, data, data)  # the repeat is processed before the candidate exists
    url = f"/api/openings/{opening['id']}"
    activity = flow.client.get(f"{url}/activity").json()["items"]
    assert activity[0]["candidate_name"] == "Asha Verma" and activity[-1]["candidate_name"] is None
    before = flow.client.get(f"{url}/uploads").json()["items"][0]["files"]
    assert [f["deleted"] for f in before] == [False, False]
    person = flow.person()
    flow.client.delete(f"/api/candidates/{person['id']}", params={"version": person["version"]})
    after = flow.client.get(f"{url}/uploads").json()["items"][0]["files"]
    assert [(f["candidate_id"], f["deleted"], f["filename"]) for f in after] == [(None, True, "")] * 2


def test_assistant_instructions_and_faq(flow):
    opening = flow.opening(calling=False)
    assert (opening["assistant_instructions"], opening["faq"]) == ("", "")
    changed = opening_input(assistant_instructions="Be brief.", faq="Office is in Indore.")
    saved = flow.client.put(
        f"/api/openings/{opening['id']}", json={**changed, "version": opening["version"]}
    ).json()
    assert (saved["assistant_instructions"], saved["faq"]) == ("Be brief.", "Office is in Indore.")
    for name, limit in (("assistant_instructions", 1500), ("faq", 3000)):
        response = flow.client.post("/api/openings", json=opening_input(**{name: "x" * (limit + 1)}))
        assert name in response.json()["error"]["fields"]


def test_sarvam_gets_instructions_faq_and_a_short_greeting():
    provider = sarvam(lambda r: httpx.Response(200, json={"attempt_id": "a"}))
    request = type(REQUEST)(**{**REQUEST.__dict__, "assistant_instructions": "Be brief.", "faq": "Q and A"})
    config = provider.body(request)["app_config"]
    assert config["agent_variables"]["assistant_instructions"] == "Be brief."
    assert config["agent_variables"]["faq"] == "Q and A"
    greeting = config["app_overrides"]["initial_bot_message"]
    assert "AI" in greeting and "Priya" in greeting and "Nurse" not in greeting
    body = simulator.payload(
        "a", "c", "+919876543201", 1, "hi", "Acme", "Nurse", "Priya", [], datetime.now(UTC)
    )
    assert body["interaction_transcript"][0]["en_text"].startswith("Hello, this is an AI assistant")
    english = simulator.payload(
        "a", "c", "+919876543201", 1, "en", "Acme", "Nurse", "Priya", [], datetime.now(UTC)
    )
    assert body["interaction_transcript"] == english["interaction_transcript"]
    assert body["final_agent_variables"]["summary"] == english["final_agent_variables"]["summary"]
    greeting_en = sarvam(lambda r: None).body(type(REQUEST)(**{**REQUEST.__dict__, "language": "en"}))
    assert (
        greeting_en["app_config"]["app_overrides"]["initial_bot_message"]
        == english["interaction_transcript"][0]["en_text"]
    )


@pytest.mark.parametrize("response", [
    httpx.Response(429), httpx.Response(400, json={"detail": "Concurrency limit reached"}),
    httpx.Response(403, json={"detail": "No capacity available"}),
])
def test_a_capacity_refusal_is_not_an_attempt(flow, response):
    provider = sarvam(lambda r: response)
    with pytest.raises(NotSent):
        provider.create_call(REQUEST)


def test_csv_phone_is_readable_and_free_text_still_guarded(flow):
    opening = flow.opening(questions=[{"id": "q", "text": "@x", "kind": "text", "accept": None}])
    flow.upload(opening, resume("Asha Verma", 1))
    flow.run()
    text = flow.client.get(f"/api/openings/{opening['id']}/shortlist.csv").content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text)))
    assert rows[1][1] == "+91 00000 00001" and rows[0][4] == "'@x"
    with session_factory()() as db:
        assert db.scalar(select(Call.phone)) == "+910000000001"
