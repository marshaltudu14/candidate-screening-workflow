"use client";
import { useState } from "react";
import { TurnCallingOn } from "@/components/openings/TurnCallingOn";
import { useApp } from "@/components/shell/AppContext";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { actionButtons, CALL_LABEL, queueCallText, type ActionButton } from "@/lib/actions";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import type { ActionBody, Candidate, MoveTarget, Opening } from "@/lib/api/types";
import { useAction } from "@/lib/hooks";
import { formError } from "@/lib/openingForm";
import { EditAnswers } from "./EditAnswers";
import { EditContact } from "./EditContact";

const DONE: Record<MoveTarget, string> = {
  matched: "Moved to Matched", shortlisted: "Shortlisted", check: "Moved to Check", not_matched: "Marked not matched",
};

/** What happens to a call once they are Matched, so the recruiter knows before agreeing. */
function callAfterMatch(candidate: Candidate, opening?: Opening): string {
  if (!candidate.phone) return "No call will be made until a phone number is added.";
  // Where a call could be queued but the server does not offer it, the number itself is the reason.
  if (["shortlisted", "unreachable", "needs_attention", "check", "not_interested"].includes(candidate.state)
    && !candidate.allowed_actions.includes("call_again")) {
    return "No call will be made: this number cannot be called again. Change the number first.";
  }
  if (!opening) return "A call may follow.";
  if (opening.status === "closed") return "No call will be made: this opening is closed.";
  if (!opening.calling_on) return "No call will be made until calling is turned on for this opening.";
  if (candidate.allowed_actions.includes("confirm_contact")) return "No call will be made until you confirm they agreed to be contacted.";
  return "They will be queued for a call.";
}

export function Actions({ candidate, opening, onChanged, onDeleted }: {
  candidate: Candidate; opening?: Opening; onChanged: () => void; onDeleted: () => void;
}) {
  // The dialog keeps the candidate it was opened on, so a change made meanwhile is refused, not overwritten.
  const [open, setOpen] = useState<{ button: ActionButton; seen: Candidate }>();
  const [more, setMore] = useState(false);
  const [note, setNote] = useState("");
  const [target, setTarget] = useState<MoveTarget | "">("");
  const [unchosen, setUnchosen] = useState(false);
  const { run, pending, error, clear } = useAction();
  const toast = useToast();
  const { paused, windowOpen, settings } = useApp();
  const buttons = actionButtons(candidate, opening);
  const seen = open?.seen ?? candidate;
  const name = seen.name ?? "this candidate";
  const close = () => { setOpen(undefined); setNote(""); setTarget(""); setUnchosen(false); clear(); };
  const stale = error?.code === "stale_version";
  const shown: ApiError | undefined = stale && open
    ? new ApiError("stale_version", "Someone else changed this while the box was open. Close it and open it again.")
    : error;

  const finish = async <R,>(change: () => Promise<R>, message: (result: R) => string, after: () => void = onChanged) => {
    let result: R | undefined;
    if (await run(async () => { result = await change(); })) {
      close();
      setMore(false);
      toast(message(result as R));
      after();
    } else onChanged();
  };
  const act = (body: Omit<ActionBody, "version">, message: (result: Candidate) => string) =>
    finish(() => api.act(seen.id, { ...body, version: seen.version }), message);

  const press = (button: ActionButton) => {
    clear();
    if (button.key === "move" && button.to !== "matched") return void act({ action: "move", to: button.to }, () => DONE[button.to!]);
    if (button.key === "confirm_contact") return void act({ action: "confirm_contact" }, () => "Contact confirmed");
    setMore(false);
    setOpen({ button, seen: candidate });
  };

  const draw = (button: ActionButton) => (
    <Button
      key={`${button.key}-${button.to ?? ""}`}
      variant={button.primary ? "primary" : "secondary"}
      className={button.danger ? "text-stop-fg" : ""}
      writes
      pending={pending}
      onClick={() => press(button)}
    >
      {button.label}
    </Button>
  );
  const first = buttons.find((b) => !b.more);
  const bar = buttons.filter((b) => b === first || b.bar);
  const rest = buttons.filter((b) => !bar.includes(b));
  const tucked = buttons.filter((b) => b.more);
  const dialog = { onClose: close, pending, error: formError(shown, (key) => key === "reason") };
  const key = open?.button.key;
  const hours = settings ? `${settings.window_start} to ${settings.window_end} India time` : undefined;

  return (
    <>
      {error && !open && <p role="alert" className="font-semibold text-stop-fg">{error.message}</p>}
      {/* Wide: the next step, then the other choices, then what cannot be taken back lightly. */}
      <div className="hidden gap-3 border-t border-line pt-3 lg:grid">
        {buttons.filter((b) => b.primary).map(draw)}
        <div className="grid grid-cols-2 gap-2">
          {buttons.filter((b) => !b.primary && !b.danger && !b.more).map(draw)}
        </div>
        {tucked.length > 0 && (
          <details>
            <summary className="cursor-pointer font-semibold">More actions</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">{tucked.map(draw)}</div>
          </details>
        )}
        <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3">
          {buttons.filter((b) => b.danger).map(draw)}
        </div>
      </div>
      {buttons.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 flex gap-2 border-t border-line bg-surface p-2 lg:hidden">
          {bar.map((b) => <div key={b.label} className="grid flex-1">{draw(b)}</div>)}
          {rest.length > 0 && <Button onClick={() => setMore(true)}>More actions</Button>}
        </div>
      )}
      {more && (
        <Sheet title="More actions" side={false} onClose={() => setMore(false)}>
          <div className="grid gap-2">{rest.map(draw)}</div>
          {error && <p role="alert" className="font-semibold text-stop-fg">{error.message}</p>}
        </Sheet>
      )}

      {key === "move" && (
        <ConfirmDialog {...dialog} title={`Move ${name} to Matched?`} confirm="Move to Matched"
          onConfirm={() => void act({ action: "move", to: "matched" }, () => DONE.matched)}>
          <p>{callAfterMatch(seen, opening)}</p>
        </ConfirmDialog>
      )}
      {key === "record" && (
        <ConfirmDialog {...dialog} title="Record what happened" confirm="Save"
          onConfirm={() => {
            if (!target) return setUnchosen(true);
            void act({ action: "move", to: target, note: note || undefined }, () => DONE[target]);
          }}>
          <Field label="Result" error={unchosen && !target ? "Choose a result." : undefined}>
            {(control) => (
              <select {...control} value={target} onChange={(e) => setTarget(e.target.value as MoveTarget | "")}>
                <option value="">Choose a result</option>
                <option value="shortlisted">Shortlist</option>
                <option value="not_matched">Mark not matched</option>
                <option value="check">Keep in Check</option>
              </select>
            )}
          </Field>
          <Field label="Note (optional)">
            {(control) => <textarea {...control} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </ConfirmDialog>
      )}
      {key === "call_again" && (
        <ConfirmDialog {...dialog} title={`Queue a call to ${name}?`} confirm={CALL_LABEL}
          onConfirm={() => void act({ action: "call_again" }, (result) =>
            result.state === "queued" ? "Queued for a call" : "Moved to Matched. Not queued yet")}>
          <p>{queueCallText(seen, { paused, windowOpen, hours })}</p>
        </ConfirmDialog>
      )}
      {key === "turn_on" && opening && (
        <TurnCallingOn opening={opening} settings={settings} pending={pending} error={shown?.message} onClose={close}
          onConfirm={() => void finish(
            () => api.setCalling(opening.id, { on: true, version: opening.version }), () => "Calling turned on")} />
      )}
      {key === "confirm_real_call" && (
        <ConfirmDialog {...dialog} title={`Call ${name} for real?`} confirm="Confirm real call"
          onConfirm={() => void act({ action: "confirm_real_call" }, () => "Real call confirmed")}>
          <p>This person will receive a phone call.</p>
        </ConfirmDialog>
      )}
      {key === "do_not_call" && (
        <ConfirmDialog {...dialog} danger title={`Do not call ${name}?`} confirm="Do not call"
          onConfirm={() => void act({ action: "do_not_call" }, () => "Marked Do not call")}>
          <p>Applies to every opening.</p>
        </ConfirmDialog>
      )}
      {key === "lift_do_not_call" && (
        <ConfirmDialog {...dialog} title={`Allow calls to ${name} again?`} confirm="Allow calls again"
          onConfirm={() => void act({ action: "lift_do_not_call", reason: note }, () => "Calls allowed again. Moved to Check.")}>
          <Field label="Reason" hint="At least 5 characters. It is kept in the history." error={error?.fields.reason}>
            {(control) => <textarea {...control} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </ConfirmDialog>
      )}
      {key === "delete" && (
        <ConfirmDialog {...dialog} danger title={`Delete ${name}?`} confirm="Delete candidate"
          onConfirm={() => void finish(() => api.deleteCandidate(seen.id, seen.version), () => "Candidate deleted", onDeleted)}>
          <p>The resume, details, answers and calls are removed. A Do not call mark stays.</p>
        </ConfirmDialog>
      )}
      {key === "edit_contact" && (
        <EditContact candidate={seen} pending={pending} error={shown} onClose={close}
          onSave={(values) => void finish(() => api.patchCandidate(seen.id, { ...values, version: seen.version }), () => "Contact saved")} />
      )}
      {key === "edit_answers" && (
        <EditAnswers candidate={seen} pending={pending} error={shown} onClose={close}
          onSave={(answers) => void finish(() => api.putAnswers(seen.id, { version: seen.version, answers }), () => "Answers saved")} />
      )}
    </>
  );
}
