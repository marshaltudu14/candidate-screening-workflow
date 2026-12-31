"""One interface, two providers. CALL_PROVIDER is the only switch."""
from dataclasses import dataclass
from typing import Protocol


class NotSent(Exception):
    """The request surely never reached the provider."""


class Rejected(Exception):
    """The provider refused the request."""


@dataclass
class OutboundRequest:
    call_id: str
    phone: str
    candidate_name: str
    company_name: str
    job_title: str
    call_context: str
    language: str  # en | hi
    questions: list[dict]  # {id, text, kind}
    assistant_instructions: str = ""
    faq: str = ""


class CallProvider(Protocol):
    name: str

    def create_call(self, req: OutboundRequest) -> str: ...


def get_provider() -> CallProvider:
    from app.settings import get_settings

    settings = get_settings()
    if settings.simulated:
        from app.calling.simulator import Simulator

        return Simulator()
    from app.calling.sarvam import Sarvam

    return Sarvam(settings)
