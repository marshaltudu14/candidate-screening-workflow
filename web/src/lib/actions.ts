import type { Action, Candidate, MoveTarget, Opening, Reason } from "./api/types";
import { refusesCalls } from "./status";

export type ActionButton = {
  key: "move" | "record" | "turn_on" | Exclude<Action, "move">; label: string; to?: MoveTarget; danger?: boolean;
  /** The page's main button. */
  primary?: boolean;
  /** Kept behind "More actions". */
  more?: boolean;
  /** Also shown beside the first button in the phone's action bar. */
  bar?: boolean;
};

const MOVES: [MoveTarget, string][] = [
  ["matched", "Move to Matched"], ["shortlisted", "Shortlist"], ["check", "Move to Check"], ["not_matched", "Mark not matched"],
];

/** Where the text tells the recruiter to record what happened, so the button is there. */
const RECORDABLE: Reason[] = [
  "wants_person", "callback_limit", "call_failed", "no_result", "incomplete_call", "wrong_number",
];

export const CALL_LABEL = "Queue a call";

type Who = Pick<Candidate, "state" | "reason" | "allowed_actions"> & Partial<Pick<Candidate, "attempts" | "calls" | "has_call">>;
type Where = Pick<Opening, "status" | "calling_on">;

/**
 * Redialling the same number is pointless once it was wrong or refuses such calls. Changing the number
 * resets the attempts, which offers it again.
 */
function sameNumberFails(who: Who): boolean {
  if (!who.attempts) return false;
  return who.reason === "wrong_number" || (who.reason === "call_failed" && refusesCalls(who));
}

/** How many turning calling on would actually call. */
export const willBeCalled = (opening: Pick<Opening, "counts" | "unconfirmed_count">) =>
  Math.max(0, opening.counts.matched + opening.counts.queued - opening.unconfirmed_count);

/** What queueing a call does and when the call is made, said before the recruiter agrees. */
export function queueCallText(
  who: Pick<Candidate, "state" | "has_call" | "allowed_actions">,
  now: { paused: boolean; windowOpen: boolean; hours?: string },
): string {
  const lines: string[] = [];
  if (who.state === "check") lines.push("This moves them to Matched.");
  if (who.has_call) lines.push("Attempts start again from zero.");
  if (who.allowed_actions.includes("confirm_contact")) {
    lines.push("No call is made until you confirm they agreed to be contacted.");
  } else if (now.paused) {
    lines.push("All calling is paused, so no call is made until it is resumed.");
  } else if (!now.windowOpen) {
    lines.push(`It is outside calling hours. The call is made when they next open${now.hours ? ` (${now.hours})` : ""}.`);
  } else {
    lines.push("The call is made as soon as a line is free.");
  }
  return lines.join(" ");
}

/** The buttons a candidate's page offers, the usual next step first. Only what the server allows is listed. */
export function actionButtons(who: Who, opening?: Where): ActionButton[] {
  const allowed = new Set(who.allowed_actions);
  const list: ActionButton[] = [];
  const closed = opening?.status === "closed";
  const off = opening?.status === "open" && !opening.calling_on;
  const redial = allowed.has("call_again") && !sameNumberFails(who);

  if (allowed.has("confirm_contact")) list.push({ key: "confirm_contact", label: "Confirm they agreed to be contacted" });
  if (allowed.has("confirm_real_call")) list.push({ key: "confirm_real_call", label: "Confirm real call" });
  // Calling off: queueing would do nothing, so switching it on is offered instead.
  if (off && (redial || who.reason === "calling_off")) list.push({ key: "turn_on", label: "Turn calling on" });
  if (allowed.has("move")) {
    if (who.reason && RECORDABLE.includes(who.reason)) list.push({ key: "record", label: "Record what happened" });
    for (const [to, label] of MOVES) {
      const already = to === who.state || (to === "matched" && who.state === "queued");
      // Nothing was read, so there is nothing to match or shortlist on.
      const unread = who.reason === "could_not_read" && (to === "matched" || to === "shortlisted");
      if (already || unread) continue;
      list.push({ key: "move", to, label, more: who.state === "shortlisted" && to === "matched" });
    }
  }
  if (redial && !off && !closed) list.push({ key: "call_again", label: CALL_LABEL });
  if (allowed.has("edit_contact")) {
    const label = who.reason === "no_phone" ? "Add number"
      : who.reason === "wrong_number" || who.reason === "number_unusable" ? "Correct number" : "Edit contact";
    list.push({ key: "edit_contact", label });
  }
  if (allowed.has("edit_answers")) list.push({ key: "edit_answers", label: "Correct answers" });
  if (allowed.has("lift_do_not_call")) list.push({ key: "lift_do_not_call", label: "Allow calls again" });
  if (allowed.has("do_not_call")) list.push({ key: "do_not_call", label: "Do not call", danger: true });
  if (allowed.has("delete")) list.push({ key: "delete", label: "Delete candidate", danger: true });

  const is = (key: ActionButton["key"], to?: MoveTarget) => (b: ActionButton) => b.key === key && b.to === to;
  const wanted: ((b: ActionButton) => boolean)[] = (() => {
    switch (who.reason) {
      case "answers_miss": return [is("move", "shortlisted")];
      case "doubtful_match": return [is("move", "matched")];
      case "no_phone": case "wrong_number": case "number_unusable": case "could_not_read": return [is("edit_contact")];
      case "call_failed":
        return refusesCalls(who) ? [is("record")] : [is("call_again"), is("turn_on"), is("record")];
      case "no_result": case "incomplete_call": return [is("call_again"), is("turn_on"), is("record")];
      case "wants_person": case "callback_limit": return [is("record")];
      case "no_contact_confirmation": return [is("confirm_contact")];
      case "simulation_queued": return [is("confirm_real_call")];
      case "calling_off": return [is("turn_on")];
      default: return who.state === "not_matched" ? [is("move", "matched")] : [];
    }
  })();
  const found = wanted.map((test) => list.findIndex(test)).find((index) => index >= 0);
  if (found !== undefined) list.unshift({ ...list.splice(found, 1)[0], primary: true });
  if (who.reason === "answers_miss") {
    const other = list.find(is("move", "not_matched"));
    if (other) other.bar = true;
  }
  return list;
}
