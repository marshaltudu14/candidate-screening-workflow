"use client";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";

export function PauseCalling({ paused, onDone }: { paused: boolean; onDone: () => void }) {
  const { run, pending, error } = useAction();
  const toast = useToast();
  const change = async () => {
    if (await run(() => api.setPaused(!paused))) {
      toast(paused ? "Calling resumed" : "Calling paused. Live calls will finish.");
      onDone();
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && <span role="alert" className="font-semibold text-stop-fg">{error.message}</span>}
      <Button writes pending={pending} onClick={change}>{paused ? "Resume calling" : "Pause calling"}</Button>
    </div>
  );
}
