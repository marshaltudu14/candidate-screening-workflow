"use client";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { DemoControls } from "@/lib/api/client";
import { when } from "@/lib/time";

export const DEMO_LABEL = "Demo with invented people. No real calls are made.";

export function DemoStrip({ demo, now }: { demo: DemoControls; now: number }) {
  const playing = useSyncExternalStore(demo.subscribe, demo.playing, () => false);
  const notice = useSyncExternalStore(demo.subscribe, demo.notice, () => null);
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <aside aria-label="Demo" className="border-b border-line bg-surface-2 px-4 py-1.5 lg:px-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex min-w-0 flex-1 basis-48 items-center gap-2 font-semibold">
          <span aria-hidden className="h-2 w-2 flex-none rounded-full bg-signal" />
          {DEMO_LABEL}
        </p>
        <Button className="sm:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>Demo controls</Button>
        <div className={`${open ? "flex" : "hidden"} flex-wrap items-center gap-2 sm:flex`}>
          <span className="font-semibold tabular-nums">{now > 0 && `Demo time ${when(new Date(now).toISOString(), 0)}`}</span>
          <Button onClick={playing ? demo.pause : demo.play}>{playing ? "Pause" : "Play"}</Button>
          <Button onClick={demo.next}>Next step</Button>
          <Button onClick={() => setConfirming(true)}>Reset demo</Button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {confirming && (
        <ConfirmDialog
          title="Reset the demo?"
          confirm="Reset demo"
          onClose={() => setConfirming(false)}
          onConfirm={() => { demo.reset(); setConfirming(false); }}
        >
          <p>Your changes in this browser are removed and the sample data starts again.</p>
        </ConfirmDialog>
      )}
    </aside>
  );
}
