"use client";
import { useApp } from "@/components/shell/AppContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { when } from "@/lib/time";

/** Testing controls, offered only while no real call can be made. */
export function SimulatedCalls() {
  const { callsSimulated, now } = useApp();
  const clock = useAction();
  const toast = useToast();
  if (!callsSimulated) return null;
  const move = async () => {
    let moved = "";
    if (await clock.run(async () => { moved = (await api.advance(180)).now; })) toast(`Test clock moved to ${when(moved, now)}`);
  };
  return (
    <Card title="Simulated calls" description="No real calls are made. Move the clock on to see later calls and retries.">
      <Button className="justify-self-start" writes pending={clock.pending} onClick={() => void move()}>
        Move test clock 3 hours
      </Button>
      {clock.error && <p role="alert" className="font-semibold text-stop-fg">{clock.error.message}</p>}
    </Card>
  );
}
