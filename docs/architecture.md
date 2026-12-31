# Architecture contract

Backend and web builders work from this file only. A change to any shape here goes through the lead.

## 1. Layout and processes

| Path | Holds | Owner |
|---|---|---|
| `backend/`, `docker-compose.yml`, `.env.example`, `.gitignore`, `README.md` | API, workers, migrations, tests | backend |
| `web/` (incl. `web/Dockerfile`, `web/README.md`) | Next.js app and demo | web |
| `.github/workflows/ci.yml` | tests, lint, build; no deploy | backend |

| Service | Command | Networks | Note |
|---|---|---|---|
| db | Postgres 17 | internal | volume |
| migrate | `alembic upgrade head` + seed user, one shot | internal | |
| api | FastAPI, port 8000 | internal, edge | |
| processor | `python -m app.processor` | **internal only** (`internal: true`) | reads and scores; has no route out |
| dialer | `python -m app.dialer` | internal, edge | the only process that calls the provider |
| web | port 3000, `web/Dockerfile` | edge | proxies `/api/*` to `API_PROXY_TARGET=http://api:8000` (Next rewrites), so same origin, no CORS |

api, processor, dialer share one image (`python:3.12-slim`; the host's 3.14 is used only for tests) and a `files` volume. No Redis or queue library: workers claim rows with `FOR UPDATE SKIP LOCKED`.

```
backend/app/  main.py settings.py db.py models.py clock.py errors.py
  auth/       routes, sessions, passwords
  openings/   routes, schemas, rescore.py, script.py, export.py
  intake/     routes, storage.py, dedupe.py
  candidates/ routes, schemas, actions.py, reconcile.py, history.py
  screening/  types.py (interface), text.py, profile.py, embed.py, ner.py, score.py, redact.py, fake.py
  calling/    provider.py (interface), simulator.py, sarvam.py, scripts.py, queue.py, results.py, webhook.py
  overview/   routes
  processor.py dialer.py seed.py
backend/scripts/download_models.py
web/src/  app/ (pages)  components/  lib/api/{types,client,http}.ts  lib/demo/{source,fixtures,replay}.ts
```

## 2. HTTP API

JSON, `snake_case`, UUID strings, ISO 8601 UTC times. Every route except login, webhook and `/api/health` needs the session.

**Errors**: `{"error":{"code":"stale_version","message":"Someone else changed this. Reload to see it.","fields":{}}}`. `message` is shown to the recruiter as is; `fields` maps input path to text.
401 `not_signed_in`, `wrong_login`; 403 `bad_request_origin`; 404 `not_found`; 409 `stale_version`, `call_in_progress`, `opening_closed`, `do_not_call`, `not_allowed`; 413 `too_large`; 422 `invalid`; 429 `too_many_attempts`; 500 `server_error`.

**Paging**: `?page=1&page_size=25` (max 100) -> `{"items":[],"total":0,"page":1,"page_size":25}`. **Freshness**: no sockets; the web polls every 3 s while the page is visible; API sends `Cache-Control: no-store`.

**Auth**: one role. Recruiters are seeded from `SEED_USERS` (`email:name:password`, comma separated). argon2id. Cookie `session` (random 256 bit, stored hashed, HttpOnly, SameSite=Lax, Secure when `COOKIE_SECURE=true`, 12 h). Every non-GET needs header `X-Requested-With: web`. 5 failed logins per email -> 15 min 429.

### 2.1 Shapes

```ts
type User = {id:string; email:string; name:string}
type Language = "en"|"hi"
type Skill = {term:string; aliases:string[]}            // term 1-60, aliases <=10
type Question = {id:string; text:string; kind:"yes_no"|"number"|"text";
  accept: null | {equals:boolean} | {min?:number; max?:number}}   // null = collect only; id set by client, unique, [a-z0-9_]{1,20}
type OpeningInput = {title:string; company_name:string; language:Language;   // 1-120
  must_have:Skill[] /*1-15*/; good_to_have:Skill[] /*0-15*/; min_years:number /*0-50*/;
  location:string|null; education:string|null;
  call_context:string /*<=1500*/; questions:Question[] /*0-8, text <=300*/}
type Opening = OpeningInput & {id:string; status:"open"|"closed"; calling_on:boolean; version:number;
  created_at:string; counts:Record<State,number>; pending_files:number}

type State = "check"|"not_matched"|"matched"|"queued"|"calling"|"shortlisted"
  |"unreachable"|"not_interested"|"do_not_call"|"needs_attention"
type Group = "matched"|"check"|"not_matched"
type Reason = "calling_off"|"opening_closed"|"no_contact_confirmation"|"simulation_queued"   // with matched
  |"doubtful_match"|"answers_miss"                                                        // with check
  |"could_not_read"|"no_phone"|"wrong_number"|"wants_person"|"call_failed"|"no_result"
  |"incomplete_call"|"callback_limit"                                                     // with needs_attention
type CandidateSummary = {id:string; opening_id:string; opening_title:string; name:string|null;
  phone:string|null; state:State; reason:Reason|null; group:Group|null; score:number|null /*0-100*/;
  decided_by:"system"|"recruiter"; attempts:number; next_call_at:string|null;
  waiting_since:string; version:number}
type Action = "move"|"call_again"|"confirm_contact"|"confirm_real_call"|"do_not_call"
  |"lift_do_not_call"|"edit_contact"|"edit_answers"|"delete"
type Candidate = CandidateSummary & {
  email:string|null; experience_years:number|null; has_resume:boolean; resume_filename:string|null;
  criteria:{kind:"must"|"good"|"experience"|"location"|"education"; term:string;
            result:"met"|"partial"|"missing"; evidence:string|null /*<=300*/}[];
  answers:{question_id:string; question:string; value:boolean|number|string|null;
           original_value:boolean|number|string|null /*set once corrected*/; accepted:boolean|null}[];
  calls:{id:string; started_at:string; ended_at:string|null;
         status:"in_progress"|"connected"|"no_answer"|"busy"|"failed"|"no_result";
         outcome:CallOutcome|null; duration_seconds:number|null; failure_reason:string|null;
         summary:string|null; transcript:{role:"agent"|"user"; en_text:string}[]; simulated:boolean}[];
  history:{at:string; actor:string /*recruiter name or "System"*/; text:string}[];
  allowed_actions:Action[] }
type CallOutcome = "completed"|"call_later"|"wrong_number"|"not_interested"|"do_not_call"|"wants_person"|"incomplete"
type UploadFile = {id:string; filename:string; status:"waiting"|"reading"|"added"|"updated"|"duplicate"|"unreadable"|"rejected";
  message:string|null; candidate_id:string|null}
type Upload = {id:string; contact_confirmed:boolean; created_at:string; files:UploadFile[]}
type Overview = {
  needs_me:CandidateSummary[] /*oldest first, max 20*/; needs_me_total:number;
  live_calls:CandidateSummary[];
  funnel:{uploaded:number; read:number; matched:number; called:number; shortlisted:number};
  call_outcomes:{key:"completed"|"no_answer"|"busy"|"failed"|"call_later"|"wrong_number"|"not_interested"|"do_not_call"|"wants_person"; count:number}[];
  states:Record<State,number>; pending_files:number; paused:boolean;
  calling_off:{opening_id:string; title:string; waiting:number}[];
  calls_simulated:boolean; now:string; calling_window_open:boolean }
```

### 2.2 Operations

| Method and path | Request | 200 response / rules |
|---|---|---|
| POST `/api/auth/login` | `{email,password}` | `User` + cookie |
| POST `/api/auth/logout` | - | `{}` |
| GET `/api/auth/me` | - | `User` |
| GET `/api/openings` | `status?`, paging | page of `Opening` |
| POST `/api/openings` | `OpeningInput` | 201 `Opening`, `calling_on=false` |
| GET `/api/openings/{id}` | - | `Opening` |
| PUT `/api/openings/{id}` | `OpeningInput & {version}` | `Opening`; re-scores (below) |
| POST `/api/openings/{id}/preview` | `OpeningInput` | `{matched,check,not_matched,moving,leaving_queue}` counts, nothing saved |
| POST `/api/script-preview` | `OpeningInput` | `{lines:string[]}` what the agent will say, with sample name |
| POST `/api/openings/{id}/calling` | `{on,version}` | `Opening` |
| POST `/api/openings/{id}/status` | `{status,version}` | `Opening`; closed: no dialling, no uploads |
| GET `/api/openings/{id}/activity` | paging | page of `{at,actor,text,candidate_id|null}` |
| POST `/api/openings/{id}/uploads` | `{contact_confirmed:boolean}` | 201 `Upload` (empty) |
| POST `/api/uploads/{id}/files` | multipart `files`, <=20 per request, 10 MB each | `Upload`. A bad type or size becomes a `rejected` file, never a failed request. Web sends a large pile in chunks |
| GET `/api/openings/{id}/uploads` | paging | page of `Upload`, newest first |
| GET `/api/candidates` | `opening_id?`, `state?` (repeatable), `q?` (name/phone/email), `sort=score|waiting|recent`, paging | page of `CandidateSummary` |
| GET `/api/candidates/{id}` | - | `Candidate` |
| PATCH `/api/candidates/{id}` | `{name?,phone?,email?,version}` | `Candidate`; phone normalised or 422; a changed phone resets attempts; then reconcile |
| POST `/api/candidates/{id}/actions` | `{action,version,to?,note?,reason?}` | `Candidate` |
| PUT `/api/candidates/{id}/answers` | `{version,answers:[{question_id,value}]}` | `Candidate`; original kept; state unchanged (recruiter then moves) |
| DELETE `/api/candidates/{id}?version=` | - | `{}` |
| GET `/api/candidates/{id}/resume` | - | file, `Content-Disposition: attachment`, `nosniff` |
| GET `/api/openings/{id}/shortlist.csv` | - | name, phone, email, years, one column per question, summary. UTF-8 BOM; cells starting `= + - @` prefixed with `'` (phone: see 2.4) |
| GET `/api/overview` | `opening_id?` | `Overview` |
| POST `/api/pause` | `{paused:boolean}` | `{paused}`; all openings; live calls finish |
| POST `/api/simulation/advance` | `{minutes:1..10080}` | `{now}`; 404 unless provider is simulator |
| POST `/api/webhooks/calls/{secret}` | Sarvam payload | see 5 |
| GET `/api/health` | - | `{ok:true}` |

Actions: `move` needs `to` in `matched|check|not_matched|shortlisted`, optional `note` (<=500); it is also how a request is resolved by hand or a queued call stopped; sets `decided_by=recruiter`. `call_again` resets attempts and queues (from shortlisted, unreachable, needs_attention, check, not_interested). `lift_do_not_call` needs `reason` (5-500). `confirm_contact` records the recruiter's consent confirmation for this candidate. `confirm_real_call` (hold `simulation_queued`) marks the candidate for the real provider. `do_not_call` lists the number; `lift_do_not_call` lifts it and puts every candidate on that number in `check`, never straight back in the queue. `edit_contact` on `no_phone` then reconciles; `could_not_read` waits for `move` (a better file arrives as a new candidate and the old one is deleted). The server computes `allowed_actions`; the web shows only those. Any change while `calling`, delete included: 409 `call_in_progress`.

### 2.3 Configurable rules (BB-10; overrides fixed values elsewhere in this file)

```ts
type FilterMode = "required"|"show"
type Rules = {experience_mode:FilterMode /*default required*/; location_mode:FilterMode /*show*/;
  education_mode:FilterMode /*show*/; not_matched_below:number /*0-100 must-have coverage %, default 50*/}
// OpeningInput (and so Opening) gains: rules:Rules
type Settings = {window_start:string /*"10:00" IST*/; window_end:string /*"19:00", after start*/;
  days:number[] /*1=Mon..7=Sun, 1-7 items, default [1,2,3,4,5,6]*/; max_attempts:number /*1-5, default 3*/;
  retry_gap_minutes:number /*15-1440, default 180*/; max_parallel:number /*1-20, default 4*/; version:number}
```
`GET /api/settings` -> `Settings`; `PUT /api/settings` with `Settings` -> `Settings` (409 `stale_version`, 422). Stored in the `settings` row. Web page `/settings`.
A `required` filter that is `partial` gives Check, `missing` gives Not matched for experience and Check for location or education; `show` never changes group or score. Coverage below `not_matched_below` gives Not matched. Window, days, attempts, gap and parallel calls come from Settings wherever this file names 10:00-19:00, Monday-Saturday, 3 attempts, 3 h or 4. The simulator's `SIM_ALWAYS_OPEN` and `SIM_RETRY_SECONDS` still override window and gap for the demo. Not configurable: the AI disclosure opening line, Do not call, never auto-rejecting.

### 2.4 Call setup, waiting reasons, retention and recruiters (overrides earlier sections where they differ)

```ts
// OpeningInput (and so Opening) gains:
//   assistant_instructions:string /*<=1500, default ""*/; faq:string /*<=3000, default ""*/
// CandidateSummary (and so Candidate and the overview lists) gains:
//   has_call:boolean; opted_out_by:"candidate"|"recruiter"|null;
//   waiting_reason:string|null   // queued only; plain words; null = next in line
// Activity entry gains candidate_name:string|null
// UploadFile gains deleted:boolean   // true: its candidate was deleted; candidate_id null, filename ""
// Settings gains retention_days:number /*0-3650, 0 = keep, default 180*/  (required on PUT)
type Recruiter = {id:string; name:string; email:string; created_at:string}
```

| Method and path | Request | 200 response / rules |
|---|---|---|
| GET `/api/users` | - | `{items:Recruiter[]}`, oldest first, not paged |
| POST `/api/users` | `{name,email,password}` password 10-200 | 201 `Recruiter`; an email in use is 422 on `email` |
| DELETE `/api/users/{id}` | - | `{}`; ends their sessions; 409 `not_allowed` for yourself or the last account. History keeps the name; adding the same email brings the account back |

- **Waiting reasons**, first that applies: `Calling is paused.` / `Calling is off for this opening.` / `Outside calling hours. Next calls Mon 4 Jan, 10:00.` / `This number was already called today. Next calls Mon 4 Jan, 10:00.` / `Next try Thu 31 Dec, 14:30.` / `Waiting for a free line.`
- **Retention**: once an hour the processor removes the resume file, resume text, evidence lines and call transcripts of candidates unchanged for `retention_days`, never while queued or calling. Group, score, answers, summaries and history stay. A purged candidate is not re-scored; the same file may be uploaded again.
- **CSV**: a validated phone is written `+91 00000 00091`; the formula guard applies to every other cell.
- **Sarvam**: `agent_variables` also carries `assistant_instructions` and `faq`. `initial_bot_message` is the AI disclosure and name confirmation only. HTTP 429, or a 4xx naming capacity or concurrency, is requeued in 5 minutes without using an attempt (Sarvam documents no such answer: unverified).
- **Simulator**: transcript and summary are English for every opening (a real `en_text` is English); question texts appear as typed.
- **Schema**: revision `0002` adds `openings.assistant_instructions`, `openings.faq`, `settings.retention_days`, `users.deleted_at`, `candidates.updated_at`.
- **Schema**: revision `0003` adds sort, search and purge indexes for large candidate lists. It creates the `pg_trgm` extension, so a hosted database must allow `CREATE EXTENSION pg_trgm`.

### 2.5 Review wave 1 (overrides earlier sections where they differ)

```ts
// CandidateSummary gains:
//   last_call_status:"in_progress"|"connected"|"no_answer"|"busy"|"failed"|"no_result"|null   // newest call
// Candidate.answers[] gains  kind:"yes_no"|"number"|"text"
// Opening gains  unconfirmed_count:number    // state "matched" and consent not yet confirmed
// Overview gains consent_waiting:{opening_id:string; title:string; waiting:number}[]   // open openings only
```

| Method and path | Request | 200 response / rules |
|---|---|---|
| POST `/api/openings/{id}/confirm-contact` | - | `{confirmed:n}`; confirms consent for exactly the people counted in `unconfirmed_count` |
| POST `/api/users/me/password` | `{current,new}` new 10-200 | `{}`; ends the user's other sessions; a wrong `current` is 422 on `current`; 429 after 5 wrong |

- **Actions**: `do_not_call` is allowed, and listed in `allowed_actions`, while `calling`; the late result is kept with the call and changes nothing but an opt-out. Every other change while `calling` stays 409.
- **Answers** may be typed without a connected call: for a candidate in `check`, `needs_attention`, `shortlisted` or `unreachable`, or with any call, `answers` lists the opening's questions (value null until typed) and `allowed_actions` has `edit_answers`. A later connected call's answers take their place.
- **Needs you** (`needs_me`, `needs_me_total`): open openings only.
- **Could not read**: once a phone is saved the candidate moves to Check, and can then be moved like anyone else.
- **No redial**: a number a call showed to be wrong, or refusing promotional calls, has no `call_again` (409 `not_allowed`) until the number is changed. Moving such a person to Matched is allowed but queues nothing: state `matched`, reason `number_unusable`, with `waiting_reason` saying why.
- **Re-scoring** never touches a person who has any call.
- **Question ids**: an id that was asked on a call and was removed, or now has another kind, is replaced by a new one on save; read the ids back from the response. CSV question columns come from the questions each call asked.
- **Sort** `recent` is by last state change.
- **Settings**: the calling window must lie within 08:00-21:00 IST. `SIM_ALWAYS_OPEN` defaults to `false`.
- **Test clock**: due results are delivered before calls expire.
- **Login**: 5 wrong passwords from one address for one email give 429 for 15 min, the same for an unknown email. Counted in the api's memory.
- **Limits**: request bodies are counted as they arrive (JSON 1 MB, one upload request 205 MB); upload requests without a session are refused before the body is read; a NUL character in any input is 422.
- **Database**: the api, processor and dialer connect as `app_service`, a role that can read and write rows only; `migrate` owns the schema and creates the role (`DB_SERVICE_PASSWORD`).
- **Webhook**: the provider calls the api directly, not through the web proxy.
- **Schema**: revision `0004` adds `candidates.typed_answers` and the index for the `recent` sort.

## 3. Candidate state machine

One function, `reconcile(candidate)`, is the only place that chooses between `matched` and `queued`. `queued` iff: group/recruiter says matched, opening open, `calling_on`, valid phone, not on Do not call, contact confirmed, and not queued under the simulator while the provider is real. Otherwise `matched` with the first failing reason. Run it after scoring, recruiter actions, opening changes and contact edits.

| From | Event | To |
|---|---|---|
| file | read, scored | `matched`/`queued`, `check`(doubtful_match), `not_matched` |
| file | unreadable | `needs_attention`(could_not_read), group null |
| file | matched but no valid phone | `needs_attention`(no_phone) |
| `queued` | dialer claims | `calling` |
| `calling` | completed, all `accept` rules pass | `shortlisted` |
| `calling` | completed, a rule fails or its answer is missing | `check`(answers_miss) |
| `calling` | no_answer, busy, failed; attempts < 3 | `queued`, +3 h |
| `calling` | no_answer, busy; attempt 3 | `unreachable` |
| `calling` | failed; attempt 3, or reason mentions NDNC | `needs_attention`(call_failed) |
| `calling` | call_later | `queued` at the asked time (default +3 h); attempt 3: `needs_attention`(callback_limit) |
| `calling` | wrong_number / wants_person / incomplete | `needs_attention` |
| `calling` | not_interested | `not_interested` |
| `calling` | do_not_call | `do_not_call`; number listed; same number in every opening leaves the queue |
| `calling` | 30 min without result | `needs_attention`(no_result), never redialled |
| any but `calling` | recruiter action | as above |

Every dial counts as an attempt. Times outside 10:00-19:00 IST Monday-Saturday move to the next opening of the window.

**Re-scoring** (PUT opening), one transaction with the rows locked: candidates with `decided_by=system`, `attempts=0`, state `check|not_matched|matched|queued` (or no_phone) are re-scored; then reconcile. Changed questions apply to calls not yet dialled; each call stores the questions it was asked.

**Duplicates**: same SHA-256 in the opening -> file `duplicate`. Same phone or email in the opening -> `updated`: newest resume replaces the old, re-scored unless recruiter-decided or already called, never a second call by itself.

## 4. Screening

```python
class TextExtractor(Protocol):
    def extract(self, data: bytes, mime: str) -> str            # raises Unreadable
class Screener(Protocol):                                        # swap this for a stronger model
    version: str
    def analyse(self, text: str) -> Analysis   # Profile(name, phone, email, years, location, education), chunks[], vectors
    def score(self, analysis: Analysis, criteria: Criteria) -> Verdict  # group, score, results[], deterministic
```

| Part | Choice (licence) |
|---|---|
| PDF | `pypdfium2` (BSD/Apache; not PyMuPDF, which is AGPL) |
| DOCX | `python-docx` (MIT), tables included |
| OCR | Tesseract `eng+hin` via apt + `pytesseract` (Apache-2.0); used for images and PDF pages with under 50 characters of text, 200 dpi |
| Name, location, title, degree | `urchade/gliner_small-v2.1` @ `4e091416cf7c3481db542c2a3d26156916f3a47f` (Apache-2.0); backbone tokenizer/config `microsoft/deberta-v3-small` @ `a36c739020e01763fe789b4b85e2df55d6180012` (MIT) |
| Phone, email, years | regular expressions and date ranges (overlaps merged) |
| Matching | `BAAI/bge-small-en-v1.5` @ `5c38ec7c405ec4b44b94cc5a9bb96e735b38267a` (MIT) through `transformers`, CLS pooling, normalised |
| Runtime | CPU `torch` from `https://download.pytorch.org/whl/cpu`, `gliner`, its pinned-range `transformers` |

Checked 2026-12-31 on PyPI/Hugging Face: licences above; `torch 2.16`, `onnxruntime`, `gliner 0.2.31` publish wheels for 3.12. **Not installed or run yet**: milestone B0 proves the image builds and both models load offline before anything depends on them.

- Models are downloaded by `download_models.py` during `docker build`; run time sets `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`. Resume text is never logged.
- `redact.py` drops name, contact, date of birth, age, gender, marital status, religion, caste, family and photo lines **before** chunking, so neither score nor evidence sees them.
- Skill result: term or alias as whole words -> `met`; else best chunk cosine >= `T_MET` 0.85 `met`, >= `T_PARTIAL` 0.64 `partial`, else `missing`. A clause naming the skill with not, no, pending, applied, expired or awaiting is `partial`. Thresholds live in settings and are tuned on the fixtures.
- Experience: `>= min_years` met; unknown or within 1 year below partial; lower missing. Location/education (when set): found met, else partial.
- Coverage = (met + 0.5 partial) / must-haves. **Matched**: every must-have and experience `met`; location and education are shown only and never change the group. **Not matched**: coverage < 0.5 or experience `missing`. **Check**: the rest. Score = 80 x coverage + 20 x good-to-have coverage (20 if none).
- Vectors are stored per candidate (float32 bytes), so preview and re-score embed only the criteria; api loads the embedder lazily. Synchronous, in batches of 200; fine to a few thousand per opening, a background job beyond that.
- Intake limits: type from magic bytes; 10 MB; first 10 pages; images <= 40 Mpx; DOCX expanded <= 50 MB; stored under a random name; 120 s per file; 3 tries then unreadable. A restart returns `reading` rows older than 5 min to `waiting`.
- Tests: `SCREENING_BACKEND=fake` injects `fake.py` (hash vectors, regex names). ML imports are lazy and in the `ml` extra, so `pip install -e .[test]` on 3.14 needs no torch and no download. DB tests use the compose Postgres (`docker compose up -d db`). `pytest -m models` runs inside the image.

## 5. Calling

```python
class CallProvider(Protocol):
    name: str                       # "simulator" | "sarvam"
    def create_call(self, req: OutboundRequest) -> str      # attempt_id
```
`CALL_PROVIDER=simulator|sarvam` is the only switch. Sarvam: `POST {SARVAM_BASE_URL}/api/outbounds/v1/orgs/{org}/workspaces/{ws}/outbounds`, header `X-API-Key`:

```json
{"app_config":{"app_id":"...","app_version":1,
   "connection_config":{"connection_id":"...","agent_phone_number":"+91..."},
   "agent_variables":{"candidate_name":"","company_name":"","job_title":"","call_context":"","language":"Hindi",
                      "questions":[{"id":"notice","text":"","kind":"number"}]},
   "app_overrides":{"initial_language_name":"Hindi","initial_bot_message":"<AI assistant, company, is this <name>>"}},
 "user_config":{"user_phone_number":"+91..."},
 "webhook_config":{"url":"{PUBLIC_BASE_URL}/api/webhooks/calls/{WEBHOOK_SECRET}","metadata":{"call_id":"<uuid>"}}}
```
Response `{"attempt_id":"..."}`. Nothing else about the candidate is sent. The opening line is fixed in `script.py` (en, hi); recruiters cannot edit it.

The Sarvam agent must be set up to return in `final_agent_variables` (README documents this): `call_outcome` (a `CallOutcome`; a refusal of further calls is `do_not_call`), `callback_at` (ISO, optional), `summary`, and `answer_<question id>` per question. Missing or unknown `call_outcome` on `connected` -> `incomplete`. Answers are coerced to the question kind; uncoercible = missing.

**Webhook** body = the documented payload (`attempt_id, status, channel_info, app_id, app_version, duration, interaction_id, failure_reason, final_agent_variables, webhook_config, interaction_transcript`); unknown fields ignored; <= 1 MB. Sarvam documents no signature, so the secret is in the path (>= 32 random chars, constant-time compare; never log this path or `webhook_config.url`; rotate by config). Wrong secret 401; unknown attempt 404; repeat `200 {"status":"duplicate"}`; applied `200 {"status":"ok"}`. Find the call by `attempt_id`, else by `metadata.call_id` when that call has no attempt_id yet. The call row is locked while applying.

A result changes the candidate only if it is still on that call (`current_call_id`; recruiter actions clear it). Otherwise it is stored on the call only. `do_not_call` is honoured **always**, late or not.

**Dialer**, every 2 s, single active instance (Postgres advisory lock): if not paused and the window is open, take `4 - calls in progress` candidates from `queued` with `next_call_at <= now`, open calling opening, number not listed, not in a call elsewhere, and not automatically called today for **another** opening. In one transaction set `calling`, `attempts+1`, insert the call; commit; then POST. Connection refused (surely not sent): requeue in 5 min, attempt not counted. 4xx: `needs_attention`(call_failed). Timeout or 5xx: leave `calling`; webhook or the 30 min rule settles it. A crash does the same. Never redial on doubt.

**Simulator** returns an attempt_id, and the dialer later POSTs a documented-shape payload to the **same webhook route** over HTTP. Outcome by the last two digits of the phone: 02 answers miss, 03 never answers, 04 busy then completes, 05 call later, 06 wrong number, 07 not interested, 08 do not call, 09 wants a person, 10 NDNC failure, 11 no result; anything else completes with passing answers. Transcript and summary in English (2.4).

**Demo clock** (simulator only): `now = real + settings.clock_offset`, used by all scheduling; `advance` moves it. Simulator defaults: `SIM_ALWAYS_OPEN=false`, `SIM_RETRY_SECONDS=20`, `SIM_RESULT_SECONDS=8`, `SIM_NO_RESULT_SECONDS=60`. Real provider ignores all `SIM_*`.

**Sample numbers** are `+91 00000 000NN`: accepted only under the simulator; `sarvam.py` refuses them. Startup with `sarvam` fails unless `SARVAM_API_KEY, SARVAM_ORG_ID, SARVAM_WORKSPACE_ID, SARVAM_APP_ID, SARVAM_APP_VERSION, SARVAM_CONNECTION_ID, SARVAM_AGENT_NUMBER, WEBHOOK_SECRET` and an https `PUBLIC_BASE_URL` are set. Valid real phone: Indian mobile, stored `+91XXXXXXXXXX`.

## 6. Schema (one Alembic initial revision)

All tables: `id uuid pk`, `created_at timestamptz`. Enums as text with CHECK.

| Table | Columns | Constraints and indexes |
|---|---|---|
| users | email, name, password_hash, failed_logins, locked_until | unique lower(email) |
| sessions | user_id, token_hash, expires_at | unique token_hash |
| openings | OpeningInput fields (lists as jsonb), status, calling_on, version | |
| uploads | opening_id, user_id, contact_confirmed | idx opening_id |
| files | upload_id, opening_id, filename, storage_key, sha256, mime, size, status, message, candidate_id null (sha256 nullable), tries, claimed_at | idx (status, created_at); unique (opening_id, sha256) where status not in ('duplicate','rejected') |
| candidates | opening_id, name, phone, email, state, reason, group, score, decided_by, profile jsonb, resume_text, chunks jsonb, vectors bytea, results jsonb, screener_version, resume_file_id, contact_confirmed_by, attempts, next_call_at, queued_provider, current_call_id, state_since, version | unique (opening_id, phone) where not null; unique (opening_id, email) where not null; idx (opening_id, state), (state, state_since), (next_call_at) where state='queued', phone |
| calls | candidate_id, phone, provider, attempt_id, status, outcome, questions jsonb, answers jsonb, corrected jsonb, summary, transcript jsonb, duration, failure_reason, automatic, started_at, ended_at, result_at, sim_due_at | unique attempt_id; idx (candidate_id), (phone, started_at), (status) where status='in_progress' |
| do_not_call | phone, source, lifted_at, lifted_by, lift_reason | unique phone where lifted_at is null |
| events | opening_id, candidate_id null, user_id null, text | idx (opening_id, created_at), candidate_id |
| settings | single row: paused, clock_offset_seconds | |

**Delete candidate**: remove the file from disk, the candidate and its calls (cascade); files rows keep no filename or hash; candidate events are deleted and one "Deleted a candidate" event with the recruiter's name and no personal data is written. Do-not-call rows stay.

## 7. Web and public demo

- Libraries: Next.js (App Router) + TypeScript, Recharts, `motion` (all MIT). Motion only where state changes, honouring reduced motion.
- Pages: `/login`, `/` (needs me, then funnel, outcomes, live calls, pause), `/openings`, `/openings/new`, `/openings/view?id=`, `/openings/edit?id=`, `/candidates?opening=&state=`, `/candidates/view?id=`. Ids go in the query, never a path segment, so static export works. Wide and small layouts; empty, loading, error, signed-out states.
- One interface `DataSource` in `lib/api/client.ts`: one method per row of 2.2 except webhook and health, same types, throwing `ApiError{code,message,fields}`; `uploadFiles(openingId, files, contactConfirmed, onProgress)` hides chunking; `capabilities:{demo,canUpload,needsSignIn}`. `http.ts` and `lib/demo/source.ts` implement it, chosen by `NEXT_PUBLIC_DATA_SOURCE=http|demo`. Pages import only the interface.
- Demo: `output:'export'`, `trailingSlash:true`, no base path; no rewrites in this mode. State in memory + `localStorage` (versioned key). Three openings (developer, voice process, nurse), invented people, sample numbers only, English and Hindi. "Add sample resumes" replays processing and calls on timers; moves, pause, call switch, do-not-call, corrections, delete and Reset work; CSV built in the browser. It does not read or score files: no file input; preview shows fixture counts. A permanent label says it is a demo with invented people and no real calls.
- Publishing: Vercel CLI from `web/` with `--build-env NEXT_PUBLIC_DATA_SOURCE=demo` (README), on the owner's word. The GitHub repository is public; its CI checks only.

## 8. Build order and ownership

Both sides start at once: web builds against the demo source, so nothing waits for the server.

| Step | Backend (in order) | Web |
|---|---|---|
| 0 | B0 compose, image with models loading offline, settings | W0 app shell, types, `DataSource` |
| 1 | B1 migration, auth, openings, seed | W1 demo source and fixtures, openings pages |
| 2 | B2 intake, screening, candidates, actions | W2 upload, candidate list and page |
| 3 | B3 queue, dialer, simulator, webhook, Sarvam client | W3 overview, charts, motion |
| 4 | B4 overview, export, seed data, README | W4 `http.ts`, login, static export, workflow |
| 5 | Together: full local run; a fix lands in the owner's folder | |

Seed (`python -m app.seed --demo`): the three openings and invented resumes generated as files (one scan, one unreadable, one duplicate), pushed through the real intake, simulator only.

Commands: backend `ruff check`, `pytest`; web `tsc --noEmit`, `eslint`, `next build` in both modes.

## 9. Tests that must exist

Scoring at each threshold and group boundary; redaction changes no score; injected resume text changes nothing; every state-table row; reconcile reasons; window, Sunday, 4-at-once, one-person rules; webhook wrong secret, repeat, unknown, late after recruiter move, late opt-out, early arrival; two writers (409); upload limits and disguised types; duplicate file and person; delete; CSV injection; every route refused without a session; Sarvam request equals the documented shape (mock transport, no network); demo and http sources satisfy the same types.

## 10. Rollback and old clients

Prototype, one release, nothing deployed with data: rollback is the previous commit plus a fresh volume. A web page left open across a restart sees 401 or errors and reloads. Switching the provider back to `simulator` stops all real dialling.
