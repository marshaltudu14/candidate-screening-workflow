"""Stands in for the provider. The result is posted to the same webhook route a real one would use."""
import uuid
from datetime import datetime, timedelta

from app.calling.provider import OutboundRequest
from app.calling.scripts import ANSWERS, conversation
from app.openings.script import fixed_lines, greeting

# Last two digits of the number decide what happens.
OUTCOMES = {
    "05": "call_later", "06": "wrong_number", "07": "not_interested",
    "08": "do_not_call", "09": "wants_person",
}
NDNC = "simulator: Phone number is registered under TRAI NDNC"


class Simulator:
    name = "simulator"

    def create_call(self, req: OutboundRequest) -> str:
        return f"sim-{uuid.uuid4()}"


def never_answers(phone: str) -> bool:
    """Suffix 11: the result is lost."""
    return phone.endswith("11")


def _passing(question: dict):
    rule = question.get("accept") or {}
    if question["kind"] == "yes_no":
        return rule.get("equals", True)
    if question["kind"] == "number":
        return rule.get("min", rule.get("max", 30))
    return ANSWERS["text"]


def answers_for(questions: list[dict], miss: bool) -> dict:
    answers = {q["id"]: _passing(q) for q in questions}
    if not miss:
        return answers
    for question in questions:
        rule = question.get("accept")
        if rule:
            if question["kind"] == "yes_no":
                answers[question["id"]] = not rule["equals"]
            else:
                answers[question["id"]] = rule["max"] + 1 if "max" in rule else rule["min"] - 1
            return answers
    if questions:  # nothing to fail: one answer is left out
        del answers[questions[0]["id"]]
    return answers


def payload(
    attempt_id: str,
    call_id: str,
    phone: str,
    attempt: int,
    language: str,
    company: str,
    title: str,
    name: str | None,
    questions: list[dict],
    now: datetime,
) -> dict:
    """The documented webhook body. `language` is the call's; the transcript is English either way."""
    suffix = phone[-2:]
    status, failure, outcome = "connected", None, OUTCOMES.get(suffix, "completed")
    if suffix == "03":
        status = "no_answer"
    elif suffix == "04" and attempt == 1:
        status = "busy"
    elif suffix == "10":
        status, failure = "failed", NDNC
    connected = status == "connected"
    variables = transcript = None
    if connected:
        answers = answers_for(questions, miss=suffix == "02") if outcome == "completed" else {}
        transcript, summary = conversation(
            greeting("en", company, title, name), fixed_lines("en", company, title, name)[2],
            outcome, questions, answers,
        )
        variables = {"call_outcome": outcome, "summary": summary}
        variables |= {f"answer_{key}": value for key, value in answers.items()}
        if outcome == "call_later":
            variables["callback_at"] = (now + timedelta(hours=4)).isoformat()
    return {
        "attempt_id": attempt_id,
        "status": status,
        "channel_info": {
            "channel_type": "v2v", "channel_provider": "simulator", "agent_phone_number": "+910000000000"
        },
        "app_id": "simulator",
        "app_version": 1,
        "duration": 42.0 if connected else None,
        "interaction_id": f"sim/{call_id}" if connected else None,
        "failure_reason": failure,
        "final_agent_variables": variables,
        "webhook_config": {"url": "", "metadata": {"call_id": call_id}},
        "interaction_transcript": transcript,
    }
