from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app import clock
from app.calling.provider import NotSent, OutboundRequest, Rejected
from app.calling.results import coerce, next_step
from app.calling.sarvam import Sarvam
from app.candidates.reconcile import Facts, decide
from app.models import AppSettings
from app.settings import Settings

RULES = AppSettings(window_start="10:00", window_end="19:00", days=[1, 2, 3, 4, 5, 6], max_attempts=3,
                    retry_gap_minutes=180)
NOW = datetime(2026, 12, 31, 6, 0, tzinfo=UTC)  # Thursday 11:30 IST
OK = dict(opening_open=True, calling_on=True, has_phone=True, listed=False, confirmed=True,
          simulation_hold=False)


@pytest.mark.parametrize("change,expected", [
    ({}, ("queued", None)),
    ({"has_phone": False}, ("needs_attention", "no_phone")),
    ({"listed": True}, ("do_not_call", None)),
    ({"opening_open": False}, ("matched", "opening_closed")),
    ({"calling_on": False}, ("matched", "calling_off")),
    ({"confirmed": False}, ("matched", "no_contact_confirmation")),
    ({"simulation_hold": True}, ("matched", "simulation_queued")),
])
def test_reconcile_reasons(change, expected):
    assert decide(Facts(**{**OK, **change})) == expected


@pytest.mark.parametrize("status,outcome,attempts,failure,passed,state,reason", [
    ("connected", "completed", 1, None, True, "shortlisted", None),
    ("connected", "completed", 1, None, False, "check", "answers_miss"),
    ("no_answer", None, 2, None, False, "queued", None),
    ("busy", None, 2, None, False, "queued", None),
    ("no_answer", None, 3, None, False, "unreachable", None),
    ("busy", None, 3, None, False, "unreachable", None),
    ("failed", None, 1, "x", False, "queued", None),
    ("failed", None, 3, "x", False, "needs_attention", "call_failed"),
    ("failed", None, 1, "TRAI NDNC", False, "needs_attention", "call_failed"),
    ("connected", "call_later", 1, None, False, "queued", None),
    ("connected", "call_later", 3, None, False, "needs_attention", "callback_limit"),
    ("connected", "wrong_number", 1, None, False, "needs_attention", "wrong_number"),
    ("connected", "wants_person", 1, None, False, "needs_attention", "wants_person"),
    ("connected", "incomplete", 1, None, False, "needs_attention", "incomplete_call"),
    ("connected", "not_interested", 1, None, False, "not_interested", None),
    ("connected", "do_not_call", 1, None, False, "do_not_call", None),
])
def test_every_result_row(status, outcome, attempts, failure, passed, state, reason):
    assert next_step(status, outcome, attempts, failure, passed, None, NOW, RULES)[:2] == (state, reason)


def test_answers_are_coerced_or_missing():
    assert coerce("yes_no", "Yes.") is True and coerce("yes_no", "नहीं") is False
    assert coerce("yes_no", "maybe") is None
    assert coerce("number", "1,200") == 1200 and coerce("number", "two months") is None
    assert coerce("number", "nan") is None and coerce("text", "  ") is None


@pytest.fixture
def real_window(monkeypatch):
    monkeypatch.setattr("app.clock.get_settings", lambda: Settings(sim_always_open=False))


def ist(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2027, 1, day, hour, minute, tzinfo=clock.IST)  # 2 Jan 2027 is a Saturday


@pytest.mark.parametrize("at,opens", [
    (ist(1, 9, 59), ist(1, 10)), (ist(1, 10), ist(1, 10)), (ist(1, 18, 59), ist(1, 18, 59)),
    (ist(1, 19), ist(2, 10)), (ist(2, 19), ist(4, 10)), (ist(3, 12), ist(4, 10)),
])
def test_calling_window_and_sunday(real_window, at, opens):
    assert clock.next_open(RULES, at) == opens


def test_window_follows_the_settings(real_window):
    nurses = AppSettings(window_start="11:00", window_end="17:00", days=[7])
    assert clock.next_open(nurses, ist(1, 12)) == ist(3, 11)


def sarvam(handler) -> Sarvam:
    settings = Settings(
        call_provider="sarvam", sarvam_api_key="key", sarvam_org_id="o", sarvam_workspace_id="w",
        sarvam_app_id="app", sarvam_app_version=2, sarvam_connection_id="c",
        sarvam_agent_number="+918000000000", public_base_url="https://calls.example.com",
        webhook_secret="s" * 40,
    )
    settings.check_provider()
    return Sarvam(settings, httpx.MockTransport(handler))


REQUEST = OutboundRequest(
    "11111111-1111-1111-1111-111111111111", "+919876543210", "Priya", "Acme", "Nurse", "Night work.", "hi",
    [{"id": "nights", "text": "Night shifts?", "kind": "yes_no", "accept": {"equals": True}}],
)


def test_sarvam_request_is_the_documented_shape():
    seen = {}

    def handler(request: httpx.Request):
        seen.update(url=str(request.url), key=request.headers["x-api-key"], body=request.content)
        return httpx.Response(200, json={"attempt_id": "a-1"})

    provider = sarvam(handler)
    assert provider.create_call(REQUEST) == "a-1"
    assert seen["url"] == "https://apps.sarvam.ai/api/outbounds/v1/orgs/o/workspaces/w/outbounds"
    assert seen["key"] == "key"
    body = provider.body(REQUEST)
    config = body["app_config"]
    assert set(body) == {"app_config", "user_config", "webhook_config"}
    assert config["connection_config"] == {"connection_id": "c", "agent_phone_number": "+918000000000"}
    assert config["agent_variables"] == {
        "candidate_name": "Priya", "company_name": "Acme", "job_title": "Nurse",
        "call_context": "Night work.", "language": "Hindi",
        "questions": [{"id": "nights", "text": "Night shifts?", "kind": "yes_no"}],
        "assistant_instructions": "", "faq": "",
    }
    assert config["app_overrides"]["initial_language_name"] == "Hindi"
    assert "AI" in config["app_overrides"]["initial_bot_message"]
    assert body["user_config"] == {"user_phone_number": "+919876543210"}
    assert body["webhook_config"] == {
        "url": f"https://calls.example.com/api/webhooks/calls/{'s' * 40}",
        "metadata": {"call_id": REQUEST.call_id},
    }


def test_sarvam_errors_say_whether_it_may_have_dialled():
    with pytest.raises(Rejected):
        sarvam(lambda r: httpx.Response(422, json={})).create_call(REQUEST)
    with pytest.raises(httpx.HTTPStatusError):
        sarvam(lambda r: httpx.Response(503)).create_call(REQUEST)

    def refused(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(NotSent):
        sarvam(refused).create_call(REQUEST)


def test_sarvam_refuses_sample_numbers():
    with pytest.raises(Rejected):
        sarvam(lambda r: pytest.fail("sent")).create_call(
            OutboundRequest(**{**REQUEST.__dict__, "phone": "+910000000001"})
        )


def test_half_configured_real_calling_does_not_start():
    with pytest.raises(RuntimeError, match="SARVAM_API_KEY"):
        Settings(call_provider="sarvam", public_base_url="http://x").check_provider()


def test_retry_gap_is_the_setting_for_real_calls(monkeypatch):
    monkeypatch.setattr("app.clock.get_settings", lambda: Settings(call_provider="sarvam"))
    assert clock.retry_gap(RULES) == timedelta(minutes=180)
