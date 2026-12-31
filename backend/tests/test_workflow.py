import csv
import io
import uuid

import pytest
from conftest import EMAIL, PASSWORD, WEBHOOK, Flow, opening_input, resume
from sqlalchemy import func, select

from app import processor
from app.calling.provider import NotSent, Rejected
from app.db import session_factory
from app.intake import storage
from app.models import Call, DoNotCall, ResumeFile


def only(flow: Flow) -> dict:
    return flow.person()


def calls(flow: Flow) -> int:
    with session_factory()() as db:
        return db.scalar(select(func.count()).select_from(Call))


def test_every_route_needs_a_session(anonymous):
    open_routes = {"/api/auth/login", "/api/health", "/api/webhooks/calls/{secret}"}
    checked = 0
    for route in anonymous.app.openapi()["paths"].items():
        path, methods = route
        if path in open_routes:
            continue
        url = path.replace("{opening_id}", str(uuid.uuid4())).replace("{candidate_id}", str(uuid.uuid4()))
        url = url.replace("{upload_id}", str(uuid.uuid4()))
        for method in methods:
            response = anonymous.request(method, url, json={}, params={"version": 1})
            assert response.status_code in (401, 422), f"{method} {path}: {response.status_code}"
            if method == "get":
                assert response.json()["error"]["code"] == "not_signed_in", path
            checked += 1
    assert checked >= 25


def test_writes_need_the_web_header(anonymous):
    del anonymous.headers["X-Requested-With"]
    response = anonymous.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert response.status_code == 403 and response.json()["error"]["code"] == "bad_request_origin"


@pytest.mark.parametrize("email", [EMAIL, "nobody@example.com"])
def test_five_wrong_passwords_lock_for_a_while(anonymous, email):
    codes = [anonymous.post("/api/auth/login", json={"email": email, "password": "wrong"}).status_code
             for _ in range(6)]
    assert codes == [401, 401, 401, 401, 429, 429]


def test_invalid_opening_names_the_field(client):
    response = client.post("/api/openings", json=opening_input(title="", min_years=99))
    assert response.status_code == 422
    assert set(response.json()["error"]["fields"]) == {"title", "min_years"}


def test_from_resume_to_shortlist_and_csv(flow):
    opening = flow.opening()
    assert opening["rules"]["experience_mode"] == "required"
    flow.upload(opening, resume("Asha Verma", 1))
    assert only(flow)["state"] == "queued"
    flow.run()
    person = only(flow)
    assert person["state"] == "shortlisted" and person["calls"][0]["simulated"]
    assert person["answers"] == [{"question_id": "notice", "question": "Notice period in days?", "value": 60,
                                  "kind": "number", "original_value": None, "accepted": True}]
    assert person["calls"][0]["transcript"][0]["en_text"].startswith("Hello, this is an AI assistant")
    text = flow.client.get(f"/api/openings/{opening['id']}/shortlist.csv").content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text)))
    assert rows[1][:2] == ["Asha Verma", "+91 00000 00001"]
    overview = flow.client.get("/api/overview").json()
    assert overview["funnel"] == {"uploaded": 1, "read": 1, "matched": 1, "called": 1, "shortlisted": 1}
    assert overview["calls_simulated"] is True


def test_csv_cells_cannot_be_formulas(flow):
    question = {"id": "q", "text": "=HYPERLINK(1)", "kind": "text", "accept": None}
    opening = flow.opening(questions=[question])
    flow.upload(opening, resume("Asha Verma", 1))
    flow.run()
    text = flow.client.get(f"/api/openings/{opening['id']}/shortlist.csv").content.decode("utf-8-sig")
    assert "'=HYPERLINK(1)" in text


@pytest.mark.parametrize("suffix,state,reason", [
    (2, "check", "answers_miss"), (6, "needs_attention", "wrong_number"), (7, "not_interested", None),
    (8, "do_not_call", None), (9, "needs_attention", "wants_person"),
    (10, "needs_attention", "call_failed"),
])
def test_simulated_outcomes(flow, suffix, state, reason):
    flow.upload(flow.opening(), resume("Asha Verma", suffix))
    flow.run()
    person = only(flow)
    assert (person["state"], person["reason"]) == (state, reason)


def test_three_unanswered_tries_then_unreachable(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 3))
    for attempt in (1, 2):
        flow.run()
        person = only(flow)
        assert (person["state"], person["attempts"]) == ("queued", attempt) and person["next_call_at"]
        flow.advance(1)
    flow.run()
    assert only(flow)["state"] == "unreachable" and calls(flow) == 3


def test_max_attempts_comes_from_settings(flow):
    rules = flow.client.get("/api/settings").json()
    assert (rules["max_attempts"], rules["max_parallel"], rules["days"]) == (3, 4, [1, 2, 3, 4, 5, 6])
    saved = flow.client.put("/api/settings", json={**rules, "max_attempts": 1})
    assert saved.status_code == 200 and saved.json()["version"] == rules["version"] + 1
    assert flow.client.put("/api/settings", json=rules).json()["error"]["code"] == "stale_version"
    bad = flow.client.put("/api/settings", json={**saved.json(), "window_end": "09:00"})
    assert bad.status_code == 422
    flow.upload(flow.opening(), resume("Asha Verma", 3))
    flow.run()
    assert only(flow)["state"] == "unreachable"


def test_no_result_needs_a_person_and_is_not_redialled(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 11))
    flow.run()
    assert only(flow)["state"] == "calling"
    refused = flow.act(only(flow), "move", to="check")
    assert refused.json()["error"]["code"] == "call_in_progress"
    deleted = flow.client.delete(f"/api/candidates/{only(flow)['id']}", params={"version": 9})
    assert deleted.json()["error"]["code"] == "call_in_progress"
    flow.advance(2)
    flow.run()
    assert only(flow)["reason"] == "no_result" and calls(flow) == 1


def test_at_most_the_set_number_of_calls_at_once(flow):
    flow.upload(flow.opening(), *[resume(f"Person {n}", n) for n in (11, 12, 13, 14, 15, 16)])
    flow.dial(post=lambda body: None)
    assert flow.client.get("/api/overview").json()["states"]["calling"] == 4


def test_one_person_is_not_called_twice_in_a_day_for_two_openings(flow):
    first, second = flow.opening(), flow.opening(title="Second")
    flow.upload(first, resume("Asha Verma", 1))
    flow.upload(second, resume("Asha Verma", 1))
    flow.run()
    assert sorted(p["state"] for p in flow.people()) == ["queued", "shortlisted"] and calls(flow) == 1
    flow.advance(24 * 60)
    flow.run()
    assert calls(flow) == 2


def test_pause_and_calling_off_stop_new_calls(flow):
    opening = flow.opening(calling=False)
    flow.upload(opening, resume("Asha Verma", 1))
    assert only(flow)["reason"] == "calling_off"
    assert flow.client.get("/api/overview").json()["calling_off"][0]["waiting"] == 1
    flow.client.post("/api/pause", json={"paused": True})
    flow.calling(opening, True)
    flow.run()
    assert only(flow)["state"] == "queued" and calls(flow) == 0
    flow.client.post("/api/pause", json={"paused": False})
    flow.run()
    assert only(flow)["state"] == "shortlisted"


def test_close_holds_and_reopen_needs_calling_switched_on(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Asha Verma", 1))
    url = f"/api/openings/{opening['id']}/status"
    closed = flow.client.post(url, json={"status": "closed", "version": opening["version"]}).json()
    assert only(flow)["reason"] == "opening_closed"
    refused = flow.client.post(f"/api/openings/{opening['id']}/uploads", json={"contact_confirmed": True})
    assert refused.json()["error"]["code"] == "opening_closed"
    flow.client.post(url, json={"status": "open", "version": closed["version"]})
    assert only(flow)["reason"] == "calling_off"


def test_unconfirmed_upload_waits_until_confirmed(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 1), confirmed=False)
    assert only(flow)["reason"] == "no_contact_confirmation"
    assert flow.act(only(flow), "confirm_contact").json()["state"] == "queued"


def test_changing_filters_rescreens_the_uncalled(flow):
    opening = flow.opening(calling=False)
    flow.upload(opening, resume("Asha Verma", 1, skills="Java work"))
    assert only(flow)["group"] == "check"
    new = opening_input(rules={"not_matched_below": 80})
    preview = flow.client.post(f"/api/openings/{opening['id']}/preview", json=new).json()
    assert preview == {"matched": 0, "check": 0, "not_matched": 1, "moving": 1, "leaving_queue": 0}
    assert only(flow)["group"] == "check"
    changed = flow.client.put(
        f"/api/openings/{opening['id']}", json={**new, "version": opening["version"]}
    )
    assert changed.status_code == 200 and only(flow)["group"] == "not_matched"
    stale = flow.client.put(f"/api/openings/{opening['id']}", json={**new, "version": opening["version"]})
    assert stale.json()["error"]["code"] == "stale_version"


def test_recruiter_decisions_survive_rescreening(flow):
    opening = flow.opening(calling=False)
    flow.upload(opening, resume("Asha Verma", 1, skills="Java work"))
    moved = flow.act(only(flow), "move", to="matched", note="Good fit").json()
    assert moved["decided_by"] == "recruiter" and moved["history"][-1]["actor"] == "Asha"
    flow.client.put(f"/api/openings/{opening['id']}", json={
        **opening_input(rules={"not_matched_below": 80}), "version": opening["version"]})
    assert only(flow)["group"] == "matched"


def test_second_writer_is_told(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 1))
    seen = only(flow)
    assert flow.act(seen, "move", to="check").status_code == 200
    second = flow.act(seen, "move", to="matched")
    assert second.status_code == 409 and second.json()["error"]["code"] == "stale_version"


def test_corrected_answer_keeps_the_original(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 2))
    flow.run()
    seen = only(flow)
    response = flow.client.put(f"/api/candidates/{seen['id']}/answers", json={
        "version": seen["version"], "answers": [{"question_id": "notice", "value": 15}]})
    assert response.status_code == 200, response.text
    answer = response.json()["answers"][0]
    assert (answer["value"], answer["original_value"], answer["accepted"]) == (15, 61, True)
    assert response.json()["state"] == "check" and response.json()["version"] > seen["version"]


def held_call(flow: Flow) -> dict:
    """Dials and keeps the simulated result back."""
    kept: list[dict] = []
    flow.dial(post=kept.append)
    flow.dial(post=kept.append)
    return kept[0]


def test_webhook_secret_unknown_repeat_and_late(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 1))
    body = held_call(flow)
    assert flow.client.post("/api/webhooks/calls/wrong", json=body).status_code == 401
    unknown = {**body, "attempt_id": "nope", "webhook_config": None}
    assert flow.client.post(WEBHOOK, json=unknown).status_code == 404
    assert flow.client.post(WEBHOOK, json=body).json() == {"status": "ok"}
    assert flow.client.post(WEBHOOK, json=body).json() == {"status": "duplicate"}
    assert flow.client.post(WEBHOOK, content=b"x" * (1024 * 1024 + 1)).status_code == 413


def test_result_arriving_before_the_provider_answer_is_found_by_call_id(flow):
    flow.upload(flow.opening(), resume("Asha Verma", 1))

    class Early:
        name = "simulator"

        def create_call(self, req):
            flow.post({"attempt_id": "early-1", "status": "no_answer",
                       "webhook_config": {"url": "x", "metadata": {"call_id": req.call_id}}})
            return "early-1"

    flow.dial(provider=Early())
    assert only(flow)["state"] == "queued" and only(flow)["calls"][0]["status"] == "no_answer"


@pytest.mark.parametrize("outcome,listed", [("completed", False), ("do_not_call", True)])
def test_late_result_never_overwrites_a_recruiter_but_opt_out_counts(flow, outcome, listed):
    flow.upload(flow.opening(), resume("Asha Verma", 11))
    flow.run()
    flow.advance(2)
    flow.run()
    moved = flow.act(only(flow), "move", to="check").json()
    with session_factory()() as db:
        call = db.scalar(select(Call))
    flow.post({"attempt_id": call.attempt_id, "status": "connected",
               "final_agent_variables": {"call_outcome": outcome, "answer_notice": 1}})
    person = only(flow)
    assert person["state"] == moved["state"] == "check"
    assert ("lift_do_not_call" in person["allowed_actions"]) is listed
    if listed:
        refused = flow.act(person, "move", to="matched")
        assert refused.json()["error"]["code"] == "do_not_call"


def test_opt_out_covers_every_opening_and_lifting_goes_to_check(flow):
    first, second = flow.opening(), flow.opening(title="Second", calling=False)
    flow.upload(second, resume("Asha Verma", 8))
    flow.upload(first, resume("Asha Verma", 8))
    flow.run()
    assert [p["state"] for p in flow.people()] == ["do_not_call", "do_not_call"]
    third = flow.opening(title="Third")
    flow.upload(third, resume("Asha Verma", 8))
    person = flow.person(flow.people(opening_id=third["id"])[0]["id"])
    assert person["state"] == "do_not_call" and person["allowed_actions"] == ["lift_do_not_call", "delete"]
    assert flow.act(person, "lift_do_not_call", reason="no").status_code == 422
    assert flow.act(person, "lift_do_not_call", reason="Misheard on the call").status_code == 200
    assert {p["state"] for p in flow.people()} == {"check"}


@pytest.mark.parametrize("failure,state,attempts", [
    (NotSent(), "queued", 0), (Rejected("HTTP 400"), "needs_attention", 1), (TimeoutError(), "calling", 1),
])
def test_dial_failures_never_redial_on_doubt(flow, failure, state, attempts):
    class Broken:
        name = "simulator"

        def create_call(self, req):
            raise failure

    flow.upload(flow.opening(), resume("Asha Verma", 1))
    flow.dial(provider=Broken())
    person = only(flow)
    assert (person["state"], person["attempts"]) == (state, attempts)


def test_refused_repeated_and_unreadable_files(flow):
    opening = flow.opening(calling=False)
    good = resume("Asha Verma", 1)
    result = flow.upload(
        opening, good, good, b"MZ not a resume", b"%PDF-1.7\nbroken",
        b"%PDF" + b"0" * (10 * 1024 * 1024), b"PK\x03\x04 not a document",
    )
    statuses = [f["status"] for f in result["files"]]
    assert sorted(statuses) == sorted(
        ["waiting", "duplicate", "rejected", "waiting", "rejected", "rejected"]
    )
    states = sorted((p["state"], p["reason"]) for p in flow.people())
    assert states == [("matched", "calling_off"), ("needs_attention", "could_not_read")]


def test_same_person_is_one_candidate_and_not_called_again(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Asha Verma", 1))
    flow.run()
    result = flow.upload(opening, resume("Asha Verma", 1, skills="Java, Spring and Kafka"))
    assert flow.client.get(f"/api/openings/{opening['id']}/uploads").json()["total"] == 2
    assert len(flow.people()) == 1 and only(flow)["state"] == "shortlisted" and result["files"]
    flow.run()
    assert calls(flow) == 1
    flow.act(only(flow), "call_again")
    flow.advance(1)
    flow.run()
    assert calls(flow) == 2


def test_missing_phone_is_filled_by_hand(flow):
    from app.seed import _docx

    flow.upload(flow.opening(), _docx(["Asha Verma", "5 years of experience", "Java and Spring work"]))
    person = only(flow)
    assert person["reason"] == "no_phone"
    url = f"/api/candidates/{person['id']}"
    bad = flow.client.patch(url, json={"phone": "123", "version": person["version"]})
    assert bad.status_code == 422
    fixed = flow.client.patch(url, json={"phone": "+91 00000 00001", "version": person["version"]})
    assert fixed.json()["state"] == "queued"


def test_delete_removes_the_file_and_names_nobody(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Asha Verma", 8))
    flow.run()
    person = only(flow)
    with session_factory()() as db:
        key = db.scalar(select(ResumeFile.storage_key))
    download = flow.client.get(f"/api/candidates/{person['id']}/resume")
    assert download.headers["content-disposition"].startswith("attachment")
    assert download.headers["x-content-type-options"] == "nosniff"
    gone = flow.client.delete(f"/api/candidates/{person['id']}", params={"version": person["version"]})
    assert gone.status_code == 200 and not storage.path(key).exists() and flow.people() == []
    activity = flow.client.get(f"/api/openings/{opening['id']}/activity").json()["items"]
    assert activity[0]["text"] == "Deleted a candidate." and activity[0]["actor"] == "Asha"
    assert not any("Asha Verma" in item["text"] for item in activity)
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(DoNotCall)) == 1
        assert db.scalar(select(ResumeFile.filename)) == ""


def test_a_file_left_reading_by_a_stopped_run_is_finished(flow):
    flow.upload(flow.opening(calling=False), resume("Asha Verma", 1), read=False)
    with session_factory()() as db:
        assert processor.claim(db)
        assert processor.claim(db) is None
        file = db.scalar(select(ResumeFile))
        file.claimed_at -= processor.STALE * 2
        db.commit()
    flow.read()
    assert only(flow)["group"] == "matched"


def test_demo_seed_goes_through_the_real_intake(client, flow):
    from app import seed

    with session_factory()() as db:
        assert seed.seed_demo(db) > 15
        db.commit()
    assert client.get("/api/openings").json()["total"] == 3
