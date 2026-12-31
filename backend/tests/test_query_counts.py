"""Work over many candidates reads in batches: the number of reads does not grow with the number of people."""
from contextlib import contextmanager

import pytest
from conftest import opening_input, resume
from sqlalchemy import event

from app import retention
from app.calling import queue
from app.db import session_factory

FEW, MANY = (11, 12), (13, 14, 15, 16, 17, 18)


@contextmanager
def reads():
    engine, seen = session_factory().kw["bind"], []

    def note(_conn, _cursor, statement, *_):
        if statement.lstrip().upper().startswith("SELECT"):
            seen.append(statement)

    event.listen(engine, "before_cursor_execute", note)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", note)


def people(flow, opening, suffixes):
    flow.upload(opening, *[resume(f"Person {chr(64 + n)}", n) for n in suffixes])


def switch_calling(flow, opening):
    opening = flow.client.get(f"/api/openings/{opening['id']}").json()
    with reads() as seen:
        flow.calling(opening, True)
    return len(seen)


def change_filters(flow, opening):
    now = flow.client.get(f"/api/openings/{opening['id']}").json()
    with reads() as seen:
        response = flow.client.put(
            f"/api/openings/{opening['id']}", json={**opening_input(min_years=4), "version": now["version"]}
        )
    assert response.status_code == 200, response.text
    return len(seen)


def dialer_start(flow, opening):
    with session_factory()() as db, reads() as seen:
        queue.reconcile_all(db)
        db.commit()
    return len(seen)


def purge(flow, opening):
    rules = flow.client.get("/api/settings").json()
    assert flow.client.put("/api/settings", json={**rules, "retention_days": 1}).status_code == 200
    flow.advance(2 * 24 * 60)
    with session_factory()() as db, reads() as seen:
        purged = retention.purge(db)
        db.commit()
    assert purged == len(flow.people(opening_id=opening["id"]))
    return len(seen)


@pytest.mark.parametrize("work", [switch_calling, change_filters, dialer_start, purge])
def test_reads_do_not_grow_with_candidates(flow, work):
    small = flow.opening(calling=False)
    people(flow, small, FEW)
    few = work(flow, small)
    large = flow.opening(calling=False, title="Second")
    people(flow, large, (*MANY, *FEW))
    many = work(flow, large)
    assert many <= few
    assert {p["state"] for p in flow.people(opening_id=large["id"])} <= {"matched", "queued", "not_matched"}


def test_a_listed_number_is_not_queued_when_calling_is_switched_on(flow):
    opening = flow.opening(calling=False)
    people(flow, opening, FEW)
    first = flow.person()
    assert flow.act(first, "do_not_call").status_code == 200
    other = flow.opening(calling=False, title="Second")
    people(flow, other, FEW)
    flow.calling(other, True)
    states = sorted(p["state"] for p in flow.people(opening_id=other["id"]))
    assert states == ["do_not_call", "queued"]


def test_overview_funnel_counts_each_stage(flow):
    opening = flow.opening()
    flow.upload(opening, resume("Person A", 21), resume("Person B", 22, "Cooking", 0),
                b"%PDF-1.7\nthis file is damaged\n")
    flow.run()
    for params in ({}, {"opening_id": opening["id"]}):
        out = flow.client.get("/api/overview", params=params).json()
        assert out["funnel"] == {"uploaded": 3, "read": 2, "matched": 1, "called": 1, "shortlisted": 1}
        assert {o["key"]: o["count"] for o in out["call_outcomes"]}["completed"] == 1
