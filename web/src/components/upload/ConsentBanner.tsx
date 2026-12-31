"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { Opening } from "@/lib/api/types";
import { useAction } from "@/lib/hooks";

/** One confirmation for everyone in an opening who cannot be called without it. */
export function ConsentBanner({ opening, onDone }: { opening: Opening; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const { run, pending, error, clear } = useAction();
  const toast = useToast();
  const count = opening.unconfirmed_count;
  if (!count) return null;
  const confirm = async () => {
    let confirmed = 0;
    if (!(await run(async () => { confirmed = (await api.confirmContact(opening.id)).confirmed; }))) return;
    setAsking(false);
    toast(`${confirmed} ${confirmed === 1 ? "person" : "people"} confirmed`);
    onDone();
  };
  const people = count === 1 ? "1 person agreed" : `these ${count} agreed`;
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-signal px-4 py-3">
      <p>
        {count} matched {count === 1 ? "candidate is" : "candidates are"} not called until someone confirms they agreed
        to be contacted.
      </p>
      <Button writes onClick={() => { clear(); setAsking(true); }}>Confirm {people}</Button>
      {asking && (
        <ConfirmDialog title={`Confirm ${people}?`} confirm="Confirm" pending={pending} error={error?.message}
          onClose={() => setAsking(false)} onConfirm={() => void confirm()}>
          <p>This records that they agreed to be contacted about {opening.title}. They can then be called.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
