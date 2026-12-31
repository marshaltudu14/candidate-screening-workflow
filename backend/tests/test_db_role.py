"""Postgres only (TEST_DATABASE_URL, migrated): the services' role, and what the opening lock lets through."""
import uuid

import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import ProgrammingError

from app import dbrole
from app.db import session_factory
from app.models import Event, Opening
from app.openings.routes import get_opening
from tests.conftest import DATABASE, opening_input

pytestmark = pytest.mark.skipif(not DATABASE.startswith("postgresql"), reason="needs Postgres")
ROLE, PASSWORD = "app_service_test", "only-for-this-test"


def test_the_service_role_reads_and_writes_rows_and_nothing_more(clean):
    dbrole.ensure(DATABASE, PASSWORD, ROLE)
    dbrole.ensure(DATABASE, PASSWORD, ROLE)  # every `up` runs it again
    owner = create_engine(DATABASE)
    service = create_engine(owner.url.set(username=ROLE, password=PASSWORD))
    try:
        with service.begin() as connection:
            flags = connection.execute(text(
                "select rolsuper, rolcreatedb, rolcreaterole from pg_roles where rolname = current_user"
            )).one()
            assert tuple(flags) == (False, False, False)
            connection.execute(text("update settings set paused = paused"))
            connection.execute(text("select count(*) from candidates"))
        for statement in ("create table nope (id int)", "drop table events", "truncate events"):
            with pytest.raises(ProgrammingError), service.begin() as connection:
                connection.execute(text(statement))
    finally:
        service.dispose()
        with owner.begin() as connection:
            connection.execute(text(f"drop owned by {ROLE}"))
            connection.execute(text(f"drop role {ROLE}"))
        owner.dispose()


def test_rows_can_still_be_added_to_an_opening_that_is_held(db):
    opening = Opening(**{**opening_input(), "rules": {}})
    db.add(opening)
    db.commit()
    get_opening(db, opening.id, lock=True)
    with session_factory()() as other:
        other.execute(text("set local lock_timeout = '2s'"))
        other.add(Event(id=uuid.uuid4(), opening_id=opening.id, text="Added meanwhile."))
        other.commit()
        assert other.scalar(select(Event.id)) is not None
    db.rollback()
