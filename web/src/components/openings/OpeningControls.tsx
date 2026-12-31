"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/shell/AppContext";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { Opening } from "@/lib/api/types";
import { save, useAction } from "@/lib/hooks";
import { TurnCallingOn } from "./TurnCallingOn";

export function OpeningControls({ opening, onChanged }: { opening: Opening; onChanged: () => void }) {
  // The dialog keeps the version it was opened on, so a change made meanwhile is refused.
  const [confirm, setConfirm] = useState<{ what: "calling" | "close"; version: number }>();
  const { settings } = useApp();
  const { run, pending, error, clear } = useAction();
  const toast = useToast();
  const closed = opening.status === "closed";
  const message = error?.code === "stale_version"
    ? "Someone else changed this while the box was open. Close it and open it again." : error?.message;

  const change = async (work: () => Promise<unknown>, done: string) => {
    if (await run(work)) {
      setConfirm(undefined);
      toast(done);
    }
    onChanged();
  };
  const calling = (on: boolean, version: number) => change(
    () => api.setCalling(opening.id, { on, version }), on ? "Calling turned on" : "Calling turned off");
  const status = (next: "open" | "closed", version: number) => change(
    () => api.setStatus(opening.id, { status: next, version }), next === "closed" ? "Opening closed" : "Opening reopened");
  const ask = (what: "calling" | "close") => { clear(); setConfirm({ what, version: opening.version }); };
  const close = () => { setConfirm(undefined); clear(); };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {!closed && (
          <Button writes pending={pending}
            onClick={() => (opening.calling_on ? void calling(false, opening.version) : ask("calling"))}>
            {opening.calling_on ? "Turn calling off" : "Turn calling on"}
          </Button>
        )}
        <Button disabled={opening.counts.shortlisted === 0} pending={pending}
          onClick={() => void run(async () => save(await api.exportShortlist(opening.id)))}>
          Export shortlist
        </Button>
        <Link href={`/openings/edit?id=${opening.id}`} className="btn">Edit</Link>
        <Button writes onClick={() => (closed ? void status("open", opening.version) : ask("close"))}>
          {closed ? "Reopen opening" : "Close opening"}
        </Button>
      </div>
      {opening.counts.shortlisted === 0 && <p className="muted">No one is shortlisted yet.</p>}
      {error && !confirm && <p role="alert" className="font-semibold text-stop-fg">{error.message}</p>}
      {confirm?.what === "calling" && (
        <TurnCallingOn opening={opening} settings={settings} pending={pending} error={message}
          onClose={close} onConfirm={() => void calling(true, confirm.version)} />
      )}
      {confirm?.what === "close" && (
        <ConfirmDialog title={`Close ${opening.title}?`} confirm="Close opening" pending={pending} error={message}
          onClose={close} onConfirm={() => void status("closed", confirm.version)}>
          <p>No new calls start and no files can be added. A live call finishes.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
