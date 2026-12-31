import { Check, CircleDashed, Minus } from "lucide-react";
import type { Criterion, Rules } from "@/lib/api/types";

const RESULT = {
  met: ["Met", Check, "text-good-fg"],
  partial: ["Partly", CircleDashed, "text-signal"],
  missing: ["Not found", Minus, "text-stop-fg"],
} as const;

/** The server writes "1 years". */
const oneYear = (text: string) => text.replace(/(^|\s)1 years\b/, "$11 year");

/** Says whether a criterion can change the group, so nobody reads a shown-only one as a miss. */
function weight(kind: Criterion["kind"], rules?: Rules): string {
  if (kind === "must") return "Must have";
  if (kind === "good") return "Good to have";
  const name = kind === "experience" ? "Experience" : kind === "location" ? "Location" : "Education";
  if (!rules) return name;
  return `${name}, ${rules[`${kind}_mode`] === "required" ? "must have" : "shown only"}`;
}

export function Reasons({ criteria, rules }: { criteria: Criterion[]; rules?: Rules }) {
  return (
    <section className="panel">
      <h2 className="border-b border-line px-4 py-2">Reasons</h2>
      {criteria.length === 0 && <p className="muted p-4">The resume has not been read.</p>}
      <ul>
        {criteria.map((criterion) => {
          const [label, Icon, tone] = RESULT[criterion.result];
          return (
            <li key={`${criterion.kind}-${criterion.term}`} className="grid gap-1 border-b border-line px-4 py-3 last:border-b-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{oneYear(criterion.term)}</p>
                  <p className="label muted">{weight(criterion.kind, rules)}</p>
                </div>
                <span className="label inline-flex items-center gap-1"><Icon aria-hidden size={14} className={tone} />{label}</span>
              </div>
              {criterion.evidence && (
                <blockquote className="reading border-l-2 border-line-strong pl-3">
                  {criterion.kind === "experience" ? oneYear(criterion.evidence) : criterion.evidence}
                </blockquote>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
