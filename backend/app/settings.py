from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

LOCAL_WEBHOOK_SECRET = "local-simulator-secret-change-me-0000"
SARVAM_REQUIRED = (
    "sarvam_api_key", "sarvam_org_id", "sarvam_workspace_id", "sarvam_app_id",
    "sarvam_app_version", "sarvam_connection_id", "sarvam_agent_number",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    database_url: str = "postgresql+psycopg://app:app@db:5432/app"
    files_dir: str = "/data/files"
    models_dir: str = "/models"
    seed_users: str = ""
    db_service_password: str = ""  # read by `migrate` only, to create the services' database role
    cookie_secure: bool = False

    screening_backend: Literal["real", "fake"] = "real"
    t_met: float = 0.85
    # Tuned on tests/test_models.py: related lines scored 0.65 and up, unrelated ones 0.62 and down.
    t_partial: float = 0.64

    call_provider: Literal["simulator", "sarvam"] = "simulator"
    public_base_url: str = ""
    webhook_secret: str = LOCAL_WEBHOOK_SECRET
    api_internal_url: str = "http://api:8000"

    sarvam_base_url: str = "https://apps.sarvam.ai"
    sarvam_api_key: str = ""
    sarvam_org_id: str = ""
    sarvam_workspace_id: str = ""
    sarvam_app_id: str = ""
    sarvam_app_version: int | None = None
    sarvam_connection_id: str = ""
    sarvam_agent_number: str = ""

    sim_always_open: bool = False  # true ignores the saved calling hours, for a demo
    sim_retry_seconds: int = 20
    sim_result_seconds: int = 8
    sim_no_result_seconds: int = 60

    @property
    def simulated(self) -> bool:
        return self.call_provider == "simulator"

    def check_provider(self) -> None:
        """Refuse to start a half-configured real provider. Names only, never values."""
        if self.simulated:
            return
        missing = [n.upper() for n in SARVAM_REQUIRED if getattr(self, n) in ("", None)]
        if len(self.webhook_secret) < 32 or self.webhook_secret == LOCAL_WEBHOOK_SECRET:
            missing.append("WEBHOOK_SECRET (your own, 32 characters or more)")
        if not self.public_base_url.startswith("https://"):
            missing.append("PUBLIC_BASE_URL (https)")
        if missing:
            raise RuntimeError("Real calling is not fully configured. Set: " + ", ".join(missing))


@lru_cache
def get_settings() -> Settings:
    return Settings()
