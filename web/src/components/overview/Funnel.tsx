import type { Funnel as Counts } from "@/lib/api/types";
import { Bars, share } from "./Bars";

export function Funnel({ funnel }: { funnel: Counts }) {
  // Read, Matched and Called count things the list cannot be filtered by, so they do not link.
  const steps: [string, number, string?][] = [
    ["Uploaded", funnel.uploaded, "/candidates"], ["Read", funnel.read], ["Matched", funnel.matched],
    ["Called", funnel.called], ["Shortlisted", funnel.shortlisted, "/candidates?state=shortlisted"],
  ];
  return (
    <section className="panel" aria-labelledby="funnel">
      <h2 id="funnel" className="border-b border-line px-4 py-2">Candidates by step</h2>
      <Bars
        rows={steps.map(([label, count, href]) => ({
          label, count, share: share(count, funnel.uploaded), href,
          color: label === "Shortlisted" ? "var(--good-fg)" : "var(--bar)",
        }))}
      />
    </section>
  );
}
