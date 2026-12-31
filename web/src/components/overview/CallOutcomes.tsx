import { Empty } from "@/components/ui/States";
import type { OutcomeKey, Overview } from "@/lib/api/types";
import { Bars, share } from "./Bars";

// These count calls, and the candidate list cannot be filtered by how a call ended, so no row links to it.
const GROUPS: { label: string; keys: OutcomeKey[]; color: string }[] = [
  { label: "Completed", keys: ["completed"], color: "var(--good-fg)" },
  { label: "Needs follow-up", keys: ["wrong_number", "wants_person"], color: "var(--signal)" },
  { label: "No answer or later", keys: ["no_answer", "busy", "failed", "call_later"], color: "var(--bar)" },
  { label: "Declined", keys: ["not_interested", "do_not_call"], color: "var(--stop-fg)" },
];

export function CallOutcomes({ outcomes }: { outcomes: Overview["call_outcomes"] }) {
  const sum = (keys: OutcomeKey[]) => outcomes.filter((o) => keys.includes(o.key)).reduce((n, o) => n + o.count, 0);
  const total = sum(GROUPS.flatMap((g) => g.keys));
  return (
    <section className="panel" aria-labelledby="outcomes">
      <h2 id="outcomes" className="border-b border-line px-4 py-2">Call outcomes</h2>
      {total === 0 ? <Empty text="No calls finished yet." /> : (
        <Bars rows={GROUPS.map((g) => ({ label: g.label, count: sum(g.keys), share: share(sum(g.keys), total), color: g.color }))} />
      )}
    </section>
  );
}
