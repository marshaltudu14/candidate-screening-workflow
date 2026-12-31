"""Bulk synthetic history of one client, for measuring queries: `python -m app.seed --volume 100000`.

Invented data, repeatable, Postgres only, and only into an empty database named scale_*. Candidates arrive
in opening order over five years; the newest tenth of the openings is still open. Resume text, vectors and
transcripts exist only inside the default retention period, as they would after the hourly purge.
"""
from sqlalchemy import text
from sqlalchemy.orm import Session

CANDIDATES_PER_OPENING = 333

_SQL = (
    """
    insert into users (id, created_at, email, name, password_hash, failed_logins)
    select md5('u'||u)::uuid, now() - interval '5 years', 'volume'||u||'@example.com', 'Volume '||u, '!', 0
    from generate_series(1, 5) u
    """,
    """
    insert into openings (id, created_at, title, company_name, language, must_have, good_to_have, min_years,
      call_context, questions, rules, assistant_instructions, faq, status, calling_on, version)
    select md5('o'||o)::uuid, now() - interval '5 years' * (1 - o::float / :openings), 'Opening '||o, 'Acme',
      case when o % 3 = 0 then 'hi' else 'en' end,
      '[{"term":"Java","aliases":[]},{"term":"Spring","aliases":[]}]', '[]', 3, 'Product team.',
      '[{"id":"notice","text":"Notice period in days?","kind":"number","accept":{"max": 60}}]',
      '{"experience_mode":"required","location_mode":"show","education_mode":"show","not_matched_below": 50}',
      '', '',
      case when o >= :first_open then 'open' else 'closed' end, o >= :first_open, 1
    from generate_series(0, :openings - 1) o
    """,
    """
    create temporary table v on commit drop as
    select i, md5('c'||i)::uuid as id, o, at, r, o >= :first_open as is_open,
      now() - at < interval '180 days' as kept,
      case
        when o >= :first_open and r < 0.20 then 'queued'
        when r < 0.28 then 'shortlisted'
        when r < 0.56 then 'not_matched'
        when r < 0.70 then 'check'
        when r < 0.76 then 'matched'
        when r < 0.86 then 'unreachable'
        when r < 0.91 then 'not_interested'
        when r < 0.93 then 'do_not_call'
        else 'needs_attention'
      end as state
    from (
      select i, ((i::bigint * :openings) / :n)::int as o,
        now() - interval '5 years' * (1 - i::float / :n) - interval '1 hour' as at, random() as r
      from generate_series(0, :n - 1) i
    ) s
    """,
    """
    insert into uploads (id, created_at, opening_id, user_id, contact_confirmed)
    select md5('p'||o||'-'||(i / 20))::uuid, min(at), md5('o'||o)::uuid, md5('u1')::uuid, true
    from v group by o, i / 20
    """,
    """
    insert into candidates (id, created_at, opening_id, name, phone, email, state, reason, "group", score,
      decided_by, profile, resume_text, chunks, vectors, results, screener_version, resume_file_id,
      contact_confirmed_by, attempts, next_call_at, queued_provider, state_since, updated_at, version)
    select id, at, md5('o'||o)::uuid, 'Person '||substr(md5('n'||i), 1, 8), '+919'||lpad(i::text, 9, '0'),
      'person'||i||'@example.com', state,
      case state when 'check' then 'doubtful_match' when 'matched' then 'opening_closed'
        when 'needs_attention' then case when i % 4 = 0 then 'could_not_read' else 'incomplete_call' end end,
      case when state = 'not_matched' then 'not_matched' when state = 'check' then 'check' else 'matched' end,
      (random() * 100)::int, 'system', '{"years": 4, "location": "Pune", "education": null}',
      case when kept then repeat('Java and Spring work on payment services. ', 70) end,
      case when kept then (select jsonb_agg(repeat('Java and Spring work. ', 12)) from generate_series(1, 8))
        else '[]' end,
      case when kept then decode(repeat(md5(i::text), 768), 'hex') end,
      '[{"kind":"must","term":"Java","result":"met","evidence": null},
        {"kind":"must","term":"Spring","result":"partial","evidence": null}]',
      'volume', case when kept then md5('f'||i)::uuid end, md5('u1')::uuid,
      case when state in ('shortlisted','unreachable','not_interested','do_not_call') then 3
        when state in ('check','needs_attention') and i % 2 = 0 then 2 else 0 end,
      case when state = 'queued' then now() + (random() - 0.5) * interval '2 days' end,
      case when state = 'queued' then 'simulator' end,
      at + interval '1 day', at + interval '1 day', 1
    from v order by i
    """,
    """
    insert into files (id, created_at, upload_id, opening_id, filename, storage_key, sha256, mime, size,
      status, candidate_id, tries)
    select md5('f'||i)::uuid, at, md5('p'||o||'-'||(i / 20))::uuid, md5('o'||o)::uuid, 'resume-'||i||'.pdf',
      case when kept then md5('k'||i) end, case when kept then md5('s'||i) end, 'application/pdf', 90000,
      'added', id, 1
    from v order by i
    """,
    # A pile just uploaded and not read yet.
    """
    insert into files (id, created_at, upload_id, opening_id, filename, storage_key, sha256, mime, size,
      status, tries)
    select md5('w'||w)::uuid, now() - interval '1 minute' * w / 100, md5('p'||o||'-'||(i / 20))::uuid,
      md5('o'||o)::uuid, 'new-'||w||'.pdf', md5('wk'||w), md5('ws'||w), 'application/pdf', 90000, 'waiting', 0
    from generate_series(1, least(500, :n / 10)) w join v on v.i = :n - 1 - w
    """,
    """
    insert into calls (id, created_at, candidate_id, phone, provider, attempt_id, status, outcome, questions,
      answers, corrected, summary, transcript, duration, automatic, started_at, ended_at, result_at)
    select md5('l'||v.i||'-'||k)::uuid, t.at, v.id, c.phone, 'simulator', 'a'||v.i||'-'||k,
      case when k < c.attempts then 'no_answer' when v.state = 'unreachable' then 'busy' else 'connected' end,
      case when k = c.attempts and v.state <> 'unreachable' then 'completed' end,
      '[{"id":"notice","text":"Notice period in days?","kind":"number","accept":{"max": 60}}]',
      '{"notice": 30}', '{}',
      case when k = c.attempts then 'Answered the questions and is interested in the role.' end,
      case when k = c.attempts and v.kept then
        (select jsonb_agg(jsonb_build_object('role', 'agent', 'en_text', repeat('Could you tell me? ', 5)))
         from generate_series(1, 12))
        else '[]' end,
      60, true, t.at, t.at + interval '1 minute', t.at + interval '1 minute'
    from v join candidates c on c.id = v.id
    cross join lateral generate_series(1, c.attempts) k
    cross join lateral (select v.at + interval '3 hours' * k as at) t
    order by v.i, k
    """,
    """
    insert into do_not_call (id, created_at, phone, source)
    select md5('d'||i)::uuid, at, '+919'||lpad(i::text, 9, '0'), 'call' from v where state = 'do_not_call'
    """,
    """
    insert into events (id, created_at, opening_id, candidate_id, text)
    select md5('e'||i||'-'||k)::uuid, at + interval '1 hour' * k, md5('o'||o)::uuid, id, 'Call started.'
    from v cross join generate_series(1, 5) k order by i, k
    """,
    "insert into settings (id, paused, clock_offset_seconds, window_start, window_end, days, max_attempts,"
    " retry_gap_minutes, max_parallel, retention_days, version)"
    " values (1, false, 0, '10:00', '19:00', '[1,2,3,4,5,6]', 3, 180, 4, 180, 1)",
)


def seed_volume(db: Session, candidates: int) -> dict[str, int]:
    """Loads the history and returns rows per table. The caller commits."""
    name = db.get_bind().url.database or ""
    if db.get_bind().dialect.name != "postgresql" or not name.startswith("scale_"):
        raise SystemExit("Volume data goes only into a Postgres database named scale_*")
    if db.scalar(text("select count(*) from candidates")):
        raise SystemExit("Volume data needs an empty database")
    openings = max(3, min(300, candidates // CANDIDATES_PER_OPENING))
    values = {"n": candidates, "openings": openings, "first_open": openings - max(1, openings // 10)}
    db.execute(text("select setseed(0.5)"))
    for statement in _SQL:
        db.execute(text(statement), values)
    tables = ("openings", "uploads", "files", "candidates", "calls", "events", "do_not_call")
    return {t: db.scalar(text(f"select count(*) from {t}")) for t in tables}
