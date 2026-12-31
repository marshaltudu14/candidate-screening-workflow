"""Runs against TEST_DATABASE_URL (a migrated Postgres whose name ends in _test); without it, a throwaway
SQLite file, which covers everything except row locking."""
import io
import os
import tempfile
from pathlib import Path

import pytest

_TMP = Path(tempfile.mkdtemp(prefix="screening-test-"))
DATABASE = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{(_TMP / 'test.db').as_posix()}"
os.environ.update(
    DATABASE_URL=DATABASE, FILES_DIR=str(_TMP / "files"), SCREENING_BACKEND="fake",
    CALL_PROVIDER="simulator", SIM_ALWAYS_OPEN="true", SIM_RETRY_SECONDS="20", SIM_RESULT_SECONDS="0",
    SIM_NO_RESULT_SECONDS="60", WEBHOOK_SECRET="t" * 40, COOKIE_SECURE="false",
)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import event  # noqa: E402

from app import dialer, processor, seed  # noqa: E402
from app.auth import limits  # noqa: E402
from app.calling.simulator import Simulator  # noqa: E402
from app.db import Base, session_factory  # noqa: E402
from app.main import create_app  # noqa: E402

EMAIL, PASSWORD = "asha@example.com", "correct-horse-battery"
HEADERS = {"X-Requested-With": "web"}
WEBHOOK = f"/api/webhooks/calls/{'t' * 40}"


@pytest.fixture(scope="session")
def database():
    engine = session_factory().kw["bind"]
    if engine.dialect.name == "sqlite":
        # A throwaway file: no need to wait for the disk on every commit.
        event.listen(engine, "connect", lambda c, _: c.execute("PRAGMA synchronous=OFF"))
        Base.metadata.create_all(engine)
    elif not engine.url.database.endswith("_test"):
        pytest.exit("TEST_DATABASE_URL must name a database ending in _test: its rows are deleted")
    return engine


@pytest.fixture
def clean(database):
    with database.begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            connection.execute(table.delete())
    limits.clear()


@pytest.fixture
def db(clean):
    with session_factory()() as session:
        yield session


@pytest.fixture
def anonymous(clean):
    with session_factory()() as session:
        seed.seed_users(session, f"{EMAIL}:Asha:{PASSWORD}")
        session.commit()
    with TestClient(create_app(), headers=HEADERS) as client:
        yield client


@pytest.fixture
def client(anonymous):
    response = anonymous.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert response.status_code == 200
    return anonymous


def opening_input(**changes) -> dict:
    return {
        "title": "Java developer", "company_name": "Acme", "language": "en",
        "must_have": [{"term": "Java", "aliases": []}, {"term": "Spring", "aliases": ["Spring Boot"]}],
        "good_to_have": [], "min_years": 3, "location": None, "education": None,
        "call_context": "Product team.",
        "questions": [{"id": "notice", "text": "Notice period in days?", "kind": "number",
                       "accept": {"max": 60}}],
        **changes,
    }


def resume(name: str, suffix: int, skills: str = "Java and Spring Boot work", years: int = 5) -> bytes:
    first = name.split()[0].lower()
    return seed._docx([
        name, f"Phone: +91 00000 000{suffix:02d}", f"Email: {first}{suffix}@example.com",
        f"{years} years of experience", skills,
    ])


class Flow:
    """The workflow as the three processes run it, without sleeping."""

    def __init__(self, client: TestClient):
        self.client = client

    def opening(self, calling: bool = True, **changes) -> dict:
        created = self.client.post("/api/openings", json=opening_input(**changes))
        assert created.status_code == 201, created.text
        return self.calling(created.json(), True) if calling else created.json()

    def calling(self, opening: dict, on: bool) -> dict:
        response = self.client.post(
            f"/api/openings/{opening['id']}/calling", json={"on": on, "version": opening["version"]}
        )
        assert response.status_code == 200, response.text
        return response.json()

    def upload(self, opening: dict, *files: bytes, confirmed: bool = True, read: bool = True) -> dict:
        upload = self.client.post(
            f"/api/openings/{opening['id']}/uploads", json={"contact_confirmed": confirmed}
        ).json()
        parts = [("files", (f"r{i}.docx", io.BytesIO(data))) for i, data in enumerate(files)]
        response = self.client.post(f"/api/uploads/{upload['id']}/files", files=parts)
        assert response.status_code == 200, response.text
        if read:
            self.read()
        return response.json()

    def read(self) -> None:
        with session_factory()() as session:
            while processor.tick(session):
                pass

    def post(self, body: dict) -> None:
        response = self.client.post(WEBHOOK, json=body)
        assert response.status_code == 200, response.text

    def dial(self, post=None, provider=None) -> None:
        with session_factory()() as session:
            dialer.tick(session, provider or Simulator(), post or self.post)

    def run(self, rounds: int = 3) -> None:
        for _ in range(rounds):
            self.dial()

    def people(self, **params) -> list[dict]:
        return self.client.get("/api/candidates", params={"page_size": 100, **params}).json()["items"]

    def person(self, candidate_id: str | None = None) -> dict:
        return self.client.get(f"/api/candidates/{candidate_id or self.people()[0]['id']}").json()

    def act(self, person: dict, action: str, **more):
        return self.client.post(
            f"/api/candidates/{person['id']}/actions",
            json={"action": action, "version": person["version"], **more},
        )

    def advance(self, minutes: int) -> None:
        assert self.client.post("/api/simulation/advance", json={"minutes": minutes}).status_code == 200


@pytest.fixture
def flow(client) -> Flow:
    return Flow(client)
