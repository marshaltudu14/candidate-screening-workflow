"""Sarvam instant outbound call API. Only what the call needs is sent; nothing from the resume."""
import httpx

from app.calling.provider import NotSent, OutboundRequest, Rejected
from app.openings.script import greeting
from app.screening.profile import SAMPLE
from app.settings import Settings

LANGUAGE = {"en": "English", "hi": "Hindi"}


CAPACITY_WORDS = ("capacity", "concurren", "rate limit", "too many")


def _no_capacity(response: httpx.Response) -> bool:
    """Sarvam does not document this answer: 429, or a refusal that names capacity."""
    if response.status_code == 429:
        return True
    text = response.text.lower()
    return 400 <= response.status_code < 500 and any(word in text for word in CAPACITY_WORDS)


class Sarvam:
    name = "sarvam"

    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.transport = transport

    def body(self, req: OutboundRequest) -> dict:
        s = self.settings
        language = LANGUAGE[req.language]
        opening_line = greeting(
            req.language, req.company_name, req.job_title, req.candidate_name or None
        )
        return {
            "app_config": {
                "app_id": s.sarvam_app_id,
                "app_version": s.sarvam_app_version,
                "connection_config": {
                    "connection_id": s.sarvam_connection_id,
                    "agent_phone_number": s.sarvam_agent_number,
                },
                "agent_variables": {
                    "candidate_name": req.candidate_name,
                    "company_name": req.company_name,
                    "job_title": req.job_title,
                    "call_context": req.call_context,
                    "language": language,
                    "questions": [{k: q[k] for k in ("id", "text", "kind")} for q in req.questions],
                    "assistant_instructions": req.assistant_instructions,
                    "faq": req.faq,
                },
                "app_overrides": {"initial_language_name": language, "initial_bot_message": opening_line},
            },
            "user_config": {"user_phone_number": req.phone},
            "webhook_config": {
                "url": f"{s.public_base_url.rstrip('/')}/api/webhooks/calls/{s.webhook_secret}",
                "metadata": {"call_id": req.call_id},
            },
        }

    def create_call(self, req: OutboundRequest) -> str:
        if SAMPLE.fullmatch(req.phone):
            raise Rejected("sample number")
        s = self.settings
        url = (
            f"{s.sarvam_base_url.rstrip('/')}/api/outbounds/v1/orgs/{s.sarvam_org_id}"
            f"/workspaces/{s.sarvam_workspace_id}/outbounds"
        )
        try:
            with httpx.Client(timeout=15, transport=self.transport) as client:
                response = client.post(url, json=self.body(req), headers={"X-API-Key": s.sarvam_api_key})
        except (httpx.ConnectError, httpx.ConnectTimeout) as error:
            raise NotSent(type(error).__name__) from None
        if _no_capacity(response):  # nothing was dialled: queued again, not an attempt
            raise NotSent("no capacity")
        if 400 <= response.status_code < 500:
            raise Rejected(f"HTTP {response.status_code}")
        response.raise_for_status()  # 5xx: unknown whether it dials; the caller leaves the call open
        return response.json()["attempt_id"]
