"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useApp } from "@/components/shell/AppContext";
import type { CandidateSummary } from "@/lib/api/types";
import { rememberQueue } from "@/lib/queue";
import { isWaiting, needsPerson, statusOf } from "@/lib/status";
import { age } from "@/lib/time";
import { StatusChip } from "./StatusChip";
import { Track } from "./Track";

export const candidateName = (who: { name: string | null }) => who.name ?? "Name not read";

/** Keyed by whether the opening and the waiting columns are shown. */
const COLUMNS = {
  "true-true": "lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,2fr)_96px_72px_56px]",
  "true-false": "lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,2fr)_96px_56px]",
  "false-true": "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_96px_72px_56px]",
  "false-false": "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_96px_56px]",
} as const;

/**
 * A table from 1024px and two-line rows below it. `stacked` is for narrow places: the name and opening
 * take their own line, with status and age under it.
 */
export function CandidateList({ candidates, showOpening = true, stacked = false }: {
  candidates: CandidateSummary[]; showOpening?: boolean; stacked?: boolean;
}) {
  const { now, maxAttempts } = useApp();
  const reduced = useReducedMotion();
  const waiting = candidates.some(isWaiting);
  const columns = COLUMNS[`${showOpening}-${waiting}`];
  return (
    <div>
      {!stacked && (
        <div aria-hidden className={`label muted hidden gap-3 border-b border-l-[3px] border-b-line border-l-transparent px-4 py-2 lg:grid ${columns}`}>
          <span>Name</span>
          {showOpening && <span>Opening</span>}
          <span>Status</span><span>Progress</span>{waiting && <span>Waiting</span>}<span />
        </div>
      )}
      <ul>
        <AnimatePresence initial={false}>
          {candidates.map((who) => {
            const status = statusOf(who, now, maxAttempts);
            const chip = <StatusChip status={status} />;
            const waited = isWaiting(who) && <span className="muted tabular-nums">{age(who.waiting_since, now)}</span>;
            return (
              <motion.li
                key={who.id}
                layout={!reduced}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: reduced ? 0 : 0.2, ease: [0.2, 0, 0, 1] }}
                className={`border-b border-l-[3px] border-b-line last:border-b-0 ${needsPerson(who) ? "border-l-signal" : "border-l-transparent"}`}
              >
                <Link
                  href={`/candidates/view?id=${who.id}`}
                  onClick={() => rememberQueue(candidates.map((c) => c.id))}
                  className={stacked
                    ? "row grid gap-2 px-4 py-3 no-underline"
                    : `row grid min-h-14 grid-cols-1 items-center gap-x-3 gap-y-1 px-4 py-3 no-underline ${columns}`}
                >
                  <span className="min-w-0 break-words font-semibold">
                    {candidateName(who)}
                    {(stacked || showOpening) && (
                      // In the table it has its own column; below that width it sits under the name.
                      <span className={`muted block font-normal ${stacked ? "" : "lg:hidden"}`}>{who.opening_title}</span>
                    )}
                  </span>
                  {stacked ? (
                    <span className="flex flex-wrap items-center justify-between gap-2">{chip}{waited}</span>
                  ) : (
                    <>
                      {showOpening && <span className="muted hidden min-w-0 break-words lg:block">{who.opening_title}</span>}
                      <span className="justify-self-start">{chip}</span>
                      <Track status={status} />
                      {waiting && <span className="justify-self-start">{waited}</span>}
                      <span className="hidden justify-self-end font-semibold lg:block">Review</span>
                    </>
                  )}
                </Link>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
