export type User = { id: string; email: string; name: string };
export type Language = "en" | "hi";
export type Skill = { term: string; aliases: string[] };
export type QuestionKind = "yes_no" | "number" | "text";
export type Accept = null | { equals: boolean } | { min?: number; max?: number };
export type Question = { id: string; text: string; kind: QuestionKind; accept: Accept };
export type FilterMode = "required" | "show";
export type Rules = {
  experience_mode: FilterMode; location_mode: FilterMode; education_mode: FilterMode;
  not_matched_below: number;
};
export type Settings = {
  window_start: string; window_end: string; days: number[]; max_attempts: number;
  retry_gap_minutes: number; max_parallel: number; retention_days: number; version: number;
};
export type OpeningInput = {
  rules: Rules;
  title: string; company_name: string; language: Language;
  must_have: Skill[]; good_to_have: Skill[]; min_years: number;
  location: string | null; education: string | null;
  call_context: string; assistant_instructions: string; faq: string; questions: Question[];
};
export type State =
  | "check" | "not_matched" | "matched" | "queued" | "calling" | "shortlisted"
  | "unreachable" | "not_interested" | "do_not_call" | "needs_attention";
export type OpeningStatus = "open" | "closed";
export type Opening = OpeningInput & {
  id: string; status: OpeningStatus; calling_on: boolean; version: number;
  created_at: string; counts: Record<State, number>; pending_files: number;
  /** Matched people whose agreement to be contacted nobody has confirmed. */
  unconfirmed_count: number;
};
export type Group = "matched" | "check" | "not_matched";
export type Reason =
  | "calling_off" | "opening_closed" | "no_contact_confirmation" | "simulation_queued"
  | "number_unusable"
  | "doubtful_match" | "answers_miss"
  | "could_not_read" | "no_phone" | "wrong_number" | "wants_person" | "call_failed" | "no_result"
  | "incomplete_call" | "callback_limit";
export type CandidateSummary = {
  id: string; opening_id: string; opening_title: string; name: string | null;
  phone: string | null; state: State; reason: Reason | null; group: Group | null; score: number | null;
  decided_by: "system" | "recruiter"; attempts: number; next_call_at: string | null;
  waiting_since: string; version: number; has_call: boolean; waiting_reason: string | null;
  opted_out_by: "candidate" | "recruiter" | null; last_call_status: Call["status"] | null;
};
export type Action =
  | "move" | "call_again" | "confirm_contact" | "confirm_real_call" | "do_not_call"
  | "lift_do_not_call" | "edit_contact" | "edit_answers" | "delete";
export type MoveTarget = "matched" | "check" | "not_matched" | "shortlisted";
export type CallOutcome =
  | "completed" | "call_later" | "wrong_number" | "not_interested" | "do_not_call" | "wants_person" | "incomplete";
export type AnswerValue = boolean | number | string | null;
export type Criterion = {
  kind: "must" | "good" | "experience" | "location" | "education"; term: string;
  result: "met" | "partial" | "missing"; evidence: string | null;
};
export type Answer = {
  question_id: string; question: string; value: AnswerValue;
  original_value: AnswerValue; accepted: boolean | null; kind: QuestionKind;
};
export type Call = {
  id: string; started_at: string; ended_at: string | null;
  status: "in_progress" | "connected" | "no_answer" | "busy" | "failed" | "no_result";
  outcome: CallOutcome | null; duration_seconds: number | null; failure_reason: string | null;
  summary: string | null; transcript: { role: "agent" | "user"; en_text: string }[]; simulated: boolean;
};
export type HistoryEntry = { at: string; actor: string; text: string };
export type Candidate = CandidateSummary & {
  email: string | null; experience_years: number | null; has_resume: boolean; resume_filename: string | null;
  criteria: Criterion[]; answers: Answer[]; calls: Call[]; history: HistoryEntry[]; allowed_actions: Action[];
};
export type FileStatus = "waiting" | "reading" | "added" | "updated" | "duplicate" | "unreadable" | "rejected";
export type UploadFile = {
  id: string; filename: string; status: FileStatus; message: string | null; candidate_id: string | null;
  deleted?: boolean;
};
export type Upload = { id: string; contact_confirmed: boolean; created_at: string; files: UploadFile[] };
export type OutcomeKey =
  | "completed" | "no_answer" | "busy" | "failed" | "call_later" | "wrong_number"
  | "not_interested" | "do_not_call" | "wants_person";
export type Funnel = { uploaded: number; read: number; matched: number; called: number; shortlisted: number };
export type Overview = {
  needs_me: CandidateSummary[]; needs_me_total: number; live_calls: CandidateSummary[];
  funnel: Funnel; call_outcomes: { key: OutcomeKey; count: number }[];
  states: Record<State, number>; pending_files: number; paused: boolean;
  calling_off: { opening_id: string; title: string; waiting: number }[];
  calls_simulated: boolean; now: string; calling_window_open: boolean;
  consent_waiting: { opening_id: string; title: string; waiting: number }[];
};
export type Page<T> = { items: T[]; total: number; page: number; page_size: number };
export type Paging = { page?: number; page_size?: number };
export type CandidateQuery = Paging & {
  opening_id?: string; state?: State[]; q?: string; sort?: "score" | "waiting" | "recent";
};
export type ActionBody = {
  action: Exclude<Action, "edit_contact" | "edit_answers" | "delete">;
  version: number; to?: MoveTarget; note?: string; reason?: string;
};
export type ActivityEntry = HistoryEntry & { candidate_id: string | null; candidate_name: string | null };
export type NewUser = { name: string; email: string; password: string };
export type PreviewCounts = {
  matched: number; check: number; not_matched: number; moving: number; leaving_queue: number;
};
export type Download = { filename: string; blob: Blob };
