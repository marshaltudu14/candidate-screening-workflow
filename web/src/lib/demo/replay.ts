/** Plays the workflow on the sample data: processing, dialling, results and the clock. */
import type { CallOutcome } from "@/lib/api/types";
import { callLine, scriptedAnswers, talk,type DemoCandidate, type DemoState } from "./fixtures";
import { judge, nextOpen } from "./rules";

const MINUTE = 60000;
const CALL_LENGTH = 8 * MINUTE;
const NO_RESULT = 30 * MINUTE;

export const openingOf = (state: DemoState, id: string) => state.openings.find((o) => o.id === id)!;

export function log(state: DemoState, who: DemoCandidate, actor: string, text: string) {
  const at = new Date(state.clock).toISOString();
  who.history.push({ at, actor, text });
  state.events.push({ opening_id: who.opening_id, candidate_id: who.id, at, actor, text });
}

export function move(
  state: DemoState, who: DemoCandidate, to: DemoCandidate["state"], reason: DemoCandidate["reason"] = null,
) {
  if (who.state !== to || who.reason !== reason) who.since = state.clock;
  who.state = to;
  who.reason = reason;
  who.version += 1;
  if (to !== "queued") who.next_call_at = null;
}

/** A call showed this number is wrong, or that it refuses promotional calls. */
export const unusable = (state: DemoState, phone: string) =>
  state.candidates.some((c) => c.calls.some((call) => call.phone === phone &&
    (call.outcome === "wrong_number" || /do not disturb/i.test(call.failure_reason ?? ""))));

/** The only place that chooses between matched and queued. */
export function reconcile(state: DemoState, who: DemoCandidate) {
  if (who.state !== "matched" && who.state !== "queued") return;
  const open = openingOf(state, who.opening_id);
  if (!who.phone) return move(state, who, "needs_attention", "no_phone");
  if (state.dnc.includes(who.phone)) return move(state, who, "do_not_call");
  if (unusable(state, who.phone)) return move(state, who, "matched", "number_unusable");
  const reason = open.status === "closed" ? "opening_closed" : !open.calling_on ? "calling_off"
    : !who.confirmed ? "no_contact_confirmation" : null;
  if (reason) return move(state, who, "matched", reason);
  if (who.state === "queued") return;
  move(state, who, "queued");
  who.next_call_at = state.clock;
}

/** Sorts a resume that was just read, or one whose opening's criteria changed. */
export function sort(state: DemoState, who: DemoCandidate) {
  const { group } = judge(openingOf(state, who.opening_id), who);
  if (group === "check") return move(state, who, "check", "doubtful_match");
  if (group === "not_matched") return move(state, who, "not_matched");
  move(state, who, "matched");
  reconcile(state, who);
}

export const rescorable = (who: DemoCandidate) =>
  // Anyone with a call is never scored into a second automatic one.
  who.decided_by === "system" && who.calls.length === 0 &&
  (["check", "not_matched", "matched", "queued"].includes(who.state) || who.reason === "no_phone");

/** Lists a number and takes it out of every opening's queue. */
export function block(state: DemoState, phone: string, by: "candidate" | "recruiter") {
  if (!state.dnc.includes(phone)) state.dnc.push(phone);
  for (const who of state.candidates) {
    if (who.phone !== phone) continue;
    if (who.state === "queued" || who.state === "matched") move(state, who, "do_not_call");
    if (who.state === "do_not_call") who.opted_out_by = by;
  }
}

function settle(state: DemoState, who: DemoCandidate) {
  const call = who.calls.at(-1)!;
  const open = openingOf(state, who.opening_id);
  const { max_attempts, retry_gap_minutes } = state.settings;
  delete call.due;
  call.ended_at = new Date(state.clock).toISOString();
  const retry = () => {
    move(state, who, "queued");
    who.next_call_at = state.clock + retry_gap_minutes * MINUTE;
  };
  const connect = (outcome: CallOutcome, pass = true) => {
    const answers = outcome === "completed" ? scriptedAnswers(open, pass) : [];
    Object.assign(call, { status: "connected", outcome, duration_seconds: 74, ...talk(open, who.name ?? "", outcome, answers) });
    if (outcome === "completed") who.answers = answers;
  };
  // Changed by hand during the call: the result is kept with the call and changes nothing but an opt-out.
  if (who.state !== "calling") {
    connect("incomplete");
    log(state, who, "System", "A call result arrived after this was changed by hand. It is saved with the call.");
    return;
  }
  const noPickUp = (status: "no_answer" | "busy") => {
    call.status = status;
    if (who.attempts >= max_attempts) move(state, who, "unreachable");
    else retry();
  };
  const complete = (pass: boolean) => {
    connect("completed", pass);
    if (who.answers.some((a) => a.accepted === false)) move(state, who, "check", "answers_miss");
    else move(state, who, "shortlisted");
  };
  switch (who.script) {
    case "pass": complete(true); break;
    case "miss": complete(false); break;
    case "no_answer": noPickUp("no_answer"); break;
    case "busy_once":
      if (who.attempts === 1) noPickUp("busy");
      else complete(true);
      break;
    case "later":
      connect("call_later");
      if (who.attempts >= max_attempts) move(state, who, "needs_attention", "callback_limit");
      else retry();
      break;
    case "wrong": connect("wrong_number"); move(state, who, "needs_attention", "wrong_number"); break;
    case "person": connect("wants_person"); move(state, who, "needs_attention", "wants_person"); break;
    case "not_interested": connect("not_interested"); move(state, who, "not_interested"); break;
    case "dnc":
      connect("do_not_call");
      move(state, who, "do_not_call");
      block(state, who.phone!, "candidate");
      break;
    case "failed":
      call.status = "failed";
      call.failure_reason = "This number is registered as do not disturb.";
      move(state, who, "needs_attention", "call_failed");
      break;
    case "no_result": call.status = "no_result"; move(state, who, "needs_attention", "no_result"); break;
  }
  log(state, who, "System", call.status === "no_result" ? "No result came back from the call." : callLine(who.state));
}

function dial(state: DemoState) {
  if (state.paused || nextOpen(state.clock, state.settings) > state.clock) return;
  const live = state.candidates.filter((c) => c.state === "calling");
  let free = state.settings.max_parallel - live.length;
  const busy = new Set(live.map((c) => c.phone));
  for (const who of state.candidates) {
    if (free <= 0) return;
    if (who.state !== "queued" || (who.next_call_at ?? 0) > state.clock || busy.has(who.phone)) continue;
    const open = openingOf(state, who.opening_id);
    if (!open.calling_on || open.status === "closed") continue;
    move(state, who, "calling");
    who.attempts += 1;
    who.calls.push({
      id: `${who.id}-call-${who.attempts}`, started_at: new Date(state.clock).toISOString(), ended_at: null,
      status: "in_progress", outcome: null, duration_seconds: null, failure_reason: null, summary: null,
      transcript: [], simulated: true, phone: who.phone,
      due: state.clock + (who.script === "no_result" ? NO_RESULT : CALL_LENGTH),
    });
    log(state, who, "System", "Call started.");
    busy.add(who.phone);
    free -= 1;
  }
}

/** Reads the next waiting sample file. */
export function readOne(state: DemoState): boolean {
  const upload = state.uploads.find((u) => u.pending.length > 0);
  if (!upload) return false;
  const item = upload.pending.shift()!;
  const file = upload.files.find((f) => f.id === item.fileId)!;
  if (item.kind === "duplicate" || !item.person) {
    Object.assign(file, { status: "duplicate", message: "Already uploaded." });
    return true;
  }
  const who = item.person;
  who.confirmed = upload.contact_confirmed;
  state.candidates.push(who);
  if (item.kind === "unreadable") {
    move(state, who, "needs_attention", "could_not_read");
    Object.assign(file, { status: "unreadable", message: "We could not read this file. Upload a clearer copy, PDF or DOCX." });
  } else {
    sort(state, who);
    file.status = "added";
  }
  who.since = state.clock;
  file.candidate_id = who.id;
  log(state, who, "System", item.kind === "unreadable" ? "The resume could not be read." : "Added from a resume.");
  return true;
}

/** Runs everything due at the current clock. */
export function settleDue(state: DemoState) {
  for (const who of state.candidates) {
    const due = who.calls.at(-1)?.due;
    if (due !== undefined && due <= state.clock) settle(state, who);
  }
  dial(state);
}

/** The next moment at which a call starts or ends, if any. */
export function nextEvent(state: DemoState): number | null {
  const times: number[] = [];
  for (const who of state.candidates) {
    const due = who.calls.at(-1)?.due;
    if (due !== undefined) times.push(due);
    if (who.state === "queued" && !state.paused) {
      const open = openingOf(state, who.opening_id);
      if (open.calling_on && open.status === "open") {
        times.push(nextOpen(Math.max(state.clock, who.next_call_at ?? state.clock), state.settings));
      }
    }
  }
  return times.length ? Math.max(state.clock, Math.min(...times)) : null;
}

export function advanceTo(state: DemoState, target: number) {
  // Stop at each event on the way, so retries made while advancing also happen.
  for (let guard = 0; guard < 500; guard += 1) {
    const next = nextEvent(state);
    if (next === null || next > target) break;
    state.clock = Math.max(next, state.clock + MINUTE);
    settleDue(state);
  }
  state.clock = Math.max(state.clock, target);
  settleDue(state);
}

/** One second of play: a demo minute, jumping over long waits. */
export function tick(state: DemoState) {
  const next = nextEvent(state);
  state.clock = next !== null && next - state.clock > 10 * MINUTE ? next : state.clock + MINUTE;
  settleDue(state);
}
