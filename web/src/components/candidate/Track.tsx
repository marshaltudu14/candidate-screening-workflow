import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { STEPS, type Segment, type Status } from "@/lib/status";

const FILL: Record<Segment, string> = {
  done: "var(--bar)", current: "var(--action)", wait: "var(--signal)", stop: "var(--stop-fg)",
  quiet: "var(--text-2)", good: "var(--good-fg)", empty: "transparent",
};

/** The four steps a candidate passes, showing where they stand or stopped. */
export function Track({ status, times }: { status: Status; times?: (string | null)[] }) {
  const reduced = useReducedMotion();
  const full = times !== undefined;
  return (
    <div role="img" aria-label={status.trackLabel} className={full ? "w-full" : "w-24 flex-none"}>
      <div className="grid grid-cols-4 gap-[3px]">
        {status.track.map((segment, index) => (
          <div key={STEPS[index]}>
            <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--track-empty)" }}>
              {/* No fill on load; a segment that changes later fills from the left. */}
              <AnimatePresence initial={false}>
                <motion.div
                  key={segment}
                  className="h-full origin-left rounded-full"
                  style={{ background: FILL[segment] }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: reduced ? 0 : 0.2, ease: [0.2, 0, 0, 1] }}
                />
              </AnimatePresence>
            </div>
            {full && (
              <p className="label mt-1">
                {STEPS[index]}
                <span className="muted block font-normal tabular-nums">{times[index] ?? ""}</span>
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
