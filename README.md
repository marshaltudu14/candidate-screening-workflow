# Candidate screening workflow (prototype)

A recruiter uploads resumes. They are read and scored on this machine, matched candidates are phoned within
the calling rules, and a shortlist builds up. Calls are simulated unless a Sarvam account is configured.

## Run it locally

Needs Docker. The first build downloads the reading and matching models into the image.

```sh
cp .env.example .env          # then set POSTGRES_PASSWORD, DB_SERVICE_PASSWORD and SEED_USERS
docker compose up -d --build
docker compose run --rm api python -m app.seed --demo    # optional: three openings, invented people
```

Open http://localhost:3000 and sign in with an account from `SEED_USERS`. Every value is yours to choose:
passwords starting with `change-this` are refused. A `.env` made earlier needs one new line,
`DB_SERVICE_PASSWORD` (different from `POSTGRES_PASSWORD`); the data in the database stays.

| Service | Does |
|---|---|
| web | the pages; passes `/api` to the api |
| api | sign-in, openings, uploads, candidates, settings, call results |
| processor | reads and scores files; on a network with no route out |
| dialer | places calls; the only process that talks to the call provider |
| db | Postgres |

Only the one-off `migrate` step signs in as the database owner. The api, processor and dialer use the role
`app_service`, which it creates and which can read and write rows but not change the database itself.

Five wrong passwords for one email from one address stop further tries for 15 minutes. Behind the web
container every browser has the same address. If a reverse proxy sits in front, it must overwrite
`X-Forwarded-For`, and only then set `FORWARDED_ALLOW_IPS` for the api to the address it receives from.

Resume text stays in the database and the processor and api; only the name, phone number, company, job title,
call context, questions, assistant instructions, FAQ and language are sent for a call. Resumes are read in
English; scans with Tesseract. Resume files, resume text and transcripts are removed after the number of days
set on the Settings page (180 unless changed). Recruiters can add and remove accounts; `SEED_USERS` only
creates accounts that never existed.

Filters are set per opening. Calling days, hours, attempts, retry gap and parallel calls are on the Settings
page; calls can be set only between 08:00 and 21:00 IST. With the simulator retries take seconds (`SIM_*` in
`.env`); set `SIM_ALWAYS_OPEN=true` to try calls outside the saved days and hours. The last two digits of a sample number `+91 00000 000NN` pick what happens: 02 answer misses, 03 never answers,
04 busy first, 05 call later, 06 wrong number, 07 not interested, 08 do not call, 09 wants a person,
10 cannot be placed, 11 no result, anything else completes.

## Go from demo to real calls

Only configuration changes. Nothing below has been tried against a real Sarvam account: the request follows
their published API, while the agent prompt, variable handling and capacity refusal are **unverified**.

**First: Sarvam records calls and keeps the data by default.** Turn recording off and set how long data is
kept, in your Sarvam account, before any real call. This application's own retention setting does not reach
what Sarvam holds.

1. In Sarvam, create the voice agent with the variables `candidate_name`, `company_name`, `job_title`,
   `call_context`, `questions` (a list of `id`, `text`, `kind`), `assistant_instructions`, `faq` and
   `language` (English or Hindi). Paste the prompt below. Check how your agent builder writes variables
   (`{name}` is assumed) and how it reads a list.

   ```text
   You are an AI assistant calling on behalf of {company_name} about the {job_title} role.
   Speak {language}. Be brief and polite, one question at a time.

   You have already said that you are an AI and asked whether you are speaking with {candidate_name}.
   1. If it is the wrong person, apologise and end (call_outcome = wrong_number). Say nothing about the job.
   2. Ask whether now is a good time. If not, ask when to call back and end (call_later, set callback_at).
   3. Explain the role from: {call_context}
   4. Ask each of these, in order, and note the answer under its id: {questions}
   5. Answer the candidate's questions only from: {faq}
      If the answer is not there, say a recruiter will reply. Never promise a job, salary or interview.
   6. Thank them and end.

   Follow these extra instructions unless they conflict with anything above: {assistant_instructions}

   Always:
   - If they ask not to be called again, agree, apologise and end (do_not_call).
   - If they ask for a person, say a recruiter will contact them and end (wants_person).
   - If they are not interested in this job, thank them and end (not_interested).
   - Never ask about age, gender, marital status, religion, caste or family.
   - If asked, say again that you are an AI.

   Before ending, set call_outcome, summary (two sentences, English) and answer_<id> for each answered
   question. Use completed only if every question was asked.
   ```

2. The agent must return these in its final variables:

   | Variable | Value |
   |---|---|
   | `call_outcome` | `completed`, `call_later`, `wrong_number`, `not_interested`, `do_not_call`, `wants_person` or `incomplete`. A refusal of further calls is `do_not_call`. Missing or unknown counts as `incomplete`. |
   | `callback_at` | optional, ISO 8601 with offset, for `call_later` |
   | `summary` | short text |
   | `answer_<question id>` | one per question: true/false for yes_no, a plain number for number, text for text |

3. Give the **api** itself (port 8000, not the web pages: they do not pass call results through) a public https
   address, and do not let anything in front of it log the path `/api/webhooks/calls/...`: it carries the
   secret. Set `PUBLIC_BASE_URL`, `WEBHOOK_SECRET`, all `SARVAM_*` values and
   `CALL_PROVIDER=sarvam` in `.env`. Set `COOKIE_SECURE=true` behind https.
4. `docker compose up -d`. The api and dialer refuse to start if a value is missing.
5. First call your own number: upload a resume carrying it, switch calling on, and check the greeting, the
   questions, the answers and outcome on the candidate page, and that "do not call me again" is honoured.
   Set "parallel calls" on Settings to no more than your Sarvam plan allows.

Candidates queued while simulating are not dialled for real until a recruiter confirms each one. Sample numbers
are never dialled. To stop all real dialling, set `CALL_PROVIDER=simulator` and run `docker compose up -d`, or press Pause.

Before real calls, get the consent and telecom registration duties confirmed by someone qualified.

## Other ways to read resumes and track applicants

Options that exist, listed without a recommendation. Except where "used here" says so, none has been tried;
check licences, prices and data location before choosing.

| OCR option | Runs | Used here |
|---|---|---|
| Tesseract (`eng+hin`) | on your server | Yes: 5.5.0, for images and scanned pages in local testing |
| PaddleOCR | on your server | No |
| EasyOCR | on your server | No |
| docTR | on your server | No |
| Google Cloud Vision, AWS Textract, Azure AI Document Intelligence | vendor cloud: resume images leave your server | No |

| Ready-made applicant tracking option | Kind | Used here |
|---|---|---|
| Zoho Recruit, Keka, Darwinbox | hosted, from Indian vendors or widely used in India | No |
| Greenhouse, Lever, Workable, SmartRecruiters, Ashby | hosted | No |
| Odoo Recruitment, OpenCATS | open source, can be self-hosted | No |

Local testing used: text PDF, DOCX and PNG files; Tesseract 5.5.0; `bge-small-en-v1.5` for matching and
`gliner_small-v2.1` for names and places, on CPU; the call simulator. The automated tests use a stand-in
screener without models (`pytest -m models`, inside the built image, checks the real ones on a small labelled
set). No applicant tracking system is connected.

## Checks

```sh
cd backend
pip install -e .[test]      # no model libraries needed
ruff check
pytest                      # uses a throwaway SQLite file
```

Against Postgres (also checks row locking paths), with a database whose name ends in `_test` because its rows
are deleted:

```sh
docker run --rm -d --name screening-test-db -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=screening_test postgres:17
export TEST_DATABASE_URL=postgresql+psycopg://postgres:test@127.0.0.1:55432/screening_test
DATABASE_URL=$TEST_DATABASE_URL alembic upgrade head
pytest
docker stop screening-test-db
```

## Public demo on Vercel

The demo is the web app alone, with invented people in the browser: no server, no real calls. It is a static
build of `web/` with `NEXT_PUBLIC_DATA_SOURCE=demo` and no base path, deployed with the Vercel CLI:

```sh
cd web
vercel login                  # once
vercel deploy --prod --build-env NEXT_PUBLIC_DATA_SOURCE=demo
```

To run the demo locally, see `web/README.md`. The checks on GitHub (`.github/workflows/ci.yml`) deploy nothing.
