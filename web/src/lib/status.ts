import {
  Ban, CalendarClock, Check, CheckCheck, CircleHelp, Clock, FileX, Hand, Minus, Pause, Phone, PhoneMissed,
  PhoneOff, RotateCw, TriangleAlert, type LucideIcon,
} from "lucide-react";
import type { Call, CandidateSummary, HistoryEntry, Reason } from "./api/types";
import { when } from "./time";

export type Tone = "need" | "quiet" | "good-outline" | "good-fill" | "ink-outline" | "ink-fill" | "stop" | "stop-outline";
export type Segment = "done" | "current" | "wait" | "stop" | "quiet" | "good" | "empty";
export type Status = { label: string; tone: Tone; icon: LucideIcon; track: Segment[]; trackLabel: string; live?: boolean };

export const STEPS = ["Read", "Matched", "Called", "Shortlisted"] as const;

function status(
  label: string, tone: Tone, icon: LucideIcon, step: number, at: Segment, trackLabel: string,
): Status {
  const track: Segment[] = STEPS.map((_, index) => (index < step ? "done" : index === step ? at : "empty"));
  return { label, tone, icon, track, trackLabel };
}

const attention: Partial<Record<Reason, [string, LucideIcon]>> = {
  wrong_number: ["Wrong number", TriangleAlert],
  wants_person: ["Wants a person", Hand],
  call_failed: ["Call failed", TriangleAlert],
  no_result: ["No call result", TriangleAlert],
  incomplete_call: ["Call incomplete", TriangleAlert],
  callback_limit: ["Too many call-back requests", TriangleAlert],
};

type StatusInput = Pick<CandidateSummary, "state" | "reason" | "attempts" | "next_call_at"> & {
  calls?: Pick<Call, "failure_reason">[]; history?: HistoryEntry[];
} & Partial<Pick<CandidateSummary,
  "has_call" | "waiting_reason" | "opted_out_by" | "last_call_status" | "decided_by">>;

/** The number is registered to refuse the kind of call this is. */
export const refusesCalls = (candidate: { calls?: Pick<Call, "failure_reason">[] }) =>
  /do not disturb|promotional/i.test(candidate.calls?.at(-1)?.failure_reason ?? "");

/** The one place that turns a candidate's state into what the recruiter reads. */
export function statusOf(candidate: StatusInput, now: number, maxAttempts = 3): Status {
  const found = byState(candidate, now, maxAttempts);
  if (candidate.has_call !== false) return found;
  // Nobody was called, so "Called" stays empty. A "waiting for you" marker there stays.
  const called = STEPS.indexOf("Called");
  return { ...found, track: found.track.map((segment, i) => (i === called && segment !== "wait" ? "empty" : segment)) };
}

function byState(candidate: StatusInput, now: number, maxAttempts: number): Status {
  const { state, reason } = candidate;
  switch (state) {
    case "check":
      return reason === "answers_miss"
        ? status("Check answers", "need", CircleHelp, 3, "wait", "Shortlisting, waiting for you")
        : status("Check", "need", CircleHelp, 1, "wait", "Matching, waiting for you");
    case "not_matched":
      return status("Not matched", "quiet", Minus, 1, "quiet", "Stopped at matching");
    case "matched":
      return reason
        ? status("Not queued", "quiet", Pause, 2, "empty", "Matched, not queued for a call")
        : status("Matched", "good-outline", Check, 2, "empty", "Matched");
    case "queued": {
      if (candidate.attempts === 0) return status("Queued", "ink-outline", Clock, 2, "current", "Waiting to be called");
      const last = candidate.last_call_status;
      if (last === "no_answer" || last === "busy" || last === "failed") {
        return status(`No answer, attempt ${candidate.attempts} of ${maxAttempts}`, "quiet", RotateCw, 2, "current", "Calling again later");
      }
      const at = candidate.next_call_at ? `, ${when(candidate.next_call_at, now)}` : "";
      return status(`Call later${at}`, "quiet", CalendarClock, 2, "current", "Calling again later");
    }
    case "calling":
      return { ...status("Calling", "ink-fill", Phone, 2, "current", "Being called now"), live: true };
    case "shortlisted":
      return {
        label: "Shortlisted", tone: "good-fill", icon: CheckCheck,
        track: ["good", "good", "good", "good"], trackLabel: "Shortlisted",
      };
    case "unreachable":
      return status("Unreachable", "stop-outline", PhoneOff, 2, "stop", "Stopped at calling");
    case "do_not_call":
      return status("Do not call", "stop", Ban, 2, "stop", "Stopped at calling");
    case "not_interested":
      return status("Not interested", "quiet", Minus, 2, "stop", "Stopped at calling");
    case "needs_attention": {
      if (reason === "could_not_read") return status("Could not read", "need", FileX, 0, "wait", "Reading, waiting for you");
      if (reason === "no_phone") return status("No phone number", "need", PhoneMissed, 2, "wait", "Calling, waiting for you");
      const [label, icon] = (reason && attention[reason]) || (["Needs you", TriangleAlert] as [string, LucideIcon]);
      return status(label, "need", icon, 2, "wait", "Called, waiting for you");
    }
  }
}

/** Whether how long they have been here matters: something is still to happen for them. */
export const isWaiting = (candidate: Pick<CandidateSummary, "state">) =>
  ["check", "needs_attention", "matched", "queued"].includes(candidate.state);

export const yearsText = (years: number) => `${years} ${years === 1 ? "year" : "years"}`;

/** An Indian mobile as +91 98765 43210; anything else as it is. */
export const phoneText = (phone: string) => phone.replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2");

export const needsPerson =(candidate: Pick<CandidateSummary, "state">) =>
  candidate.state === "check" || candidate.state === "needs_attention";

/** One line saying why the candidate is where they are. */
export function explain(candidate: StatusInput, now: number, maxAttempts = 3): string {
  const { state, reason, next_call_at } = candidate;
  const lines: Partial<Record<Reason, string>> = {
    calling_off: "Calling is off for this opening. Turn it on to call them.",
    opening_closed: "This opening is closed, so no call is made.",
    no_contact_confirmation: "Nobody has confirmed they agreed to be contacted. Confirm it to call them.",
    simulation_queued: "Queued while calls were simulated. Confirm to call them for real.",
    number_unusable: "This number cannot be called again. Change the number first.",
    doubtful_match: "Some criteria are unclear. Read the reasons and decide.",
    answers_miss: "An answer from the call does not fit. Read it and decide.",
    could_not_read: "We could not read the resume. Add a name and phone, or upload a clearer copy.",
    no_phone: "There is no valid phone number. Add one.",
    wrong_number: "The person who answered said it was a wrong number. Correct the number.",
    wants_person: "They asked to speak to a person. Contact them, then record what happened.",
    call_failed: refusesCalls(candidate)
      ? "This number refuses promotional calls. Contact them another way, then record what happened."
      : "The call could not be made. Queue a call, or record what happened.",
    no_result: "No result came back from the call. Queue a call, or record what happened.",
    incomplete_call: "The call ended before it was finished. Queue a call, or record what happened.",
    callback_limit: "They asked to be called back after the last attempt. Contact them, then record what happened.",
  };
  if (reason && lines[reason]) return lines[reason];
  switch (state) {
    case "queued":
      if (candidate.waiting_reason) return candidate.waiting_reason;
      return next_call_at && Date.parse(next_call_at) > now ? `Call after ${when(next_call_at, now)}.` : "Waiting for a call.";
    case "calling": return "Call in progress. You can act when it ends.";
    case "shortlisted": return "Ready to share.";
    case "unreachable": return `No answer after ${maxAttempts} attempts.`;
    case "not_interested": return "They are not interested in this job.";
    case "do_not_call": {
      const who = candidate.opted_out_by === "candidate" ? "They asked not to be called."
        : candidate.opted_out_by === "recruiter" ? "Your team marked them Do not call."
          : "This number is on Do not call.";
      return `${who} This applies to every opening.`;
    }
    case "not_matched": {
      if (candidate.decided_by !== "recruiter") return "The resume does not show what this job needs.";
      const by = [...(candidate.history ?? [])].reverse().find((h) => h.actor !== "System")?.actor;
      return `Marked not matched by ${by ?? "your team"}.`;
    }
    case "matched": return "Matched and not yet queued for a call.";
    case "check": return "Read the reasons and decide.";
    case "needs_attention": return "Read the history below and decide.";
  }
}
