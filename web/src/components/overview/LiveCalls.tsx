import { CandidateList } from "@/components/candidate/CandidateList";
import { Card } from "@/components/ui/Card";
import { Empty } from "@/components/ui/States";
import type { Overview } from "@/lib/api/types";

export function LiveCalls({ overview }: { overview: Overview }) {
  const { live_calls: live, paused, calling_window_open: open, states } = overview;
  const idle = paused ? "Calling is paused."
    : !open ? "It is outside calling hours. Calls start at the next allowed time."
      : states.queued > 0 ? `${states.queued} waiting to be called.` : "No calls in progress.";
  return (
    <Card flush title={<>Calls in progress <span className="muted tabular-nums">{live.length}</span></>}>
      {live.length === 0 ? <Empty text={idle} /> : <CandidateList stacked candidates={live} />}
    </Card>
  );
}
