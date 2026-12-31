import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Status, Tone } from "@/lib/status";

// Words stay near-black on white or grey; only the icon carries the colour.
const ICON: Record<Tone, string> = {
  need: "text-signal",
  quiet: "text-text-2",
  "good-outline": "text-good-fg",
  "good-fill": "text-good-fg",
  "ink-outline": "text-text",
  "ink-fill": "text-text",
  stop: "text-stop-fg",
  "stop-outline": "text-stop-fg",
};

export function StatusChip({ status }: { status: Status }) {
  const reduced = useReducedMotion();
  const Icon = status.icon;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={status.label}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0 : 0.12 }}
        className={`label inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-text ${status.tone === "quiet" ? "bg-surface-2" : "bg-surface"}`}
      >
        {status.live && <span aria-hidden className="chip-dot h-1.5 w-1.5 rounded-full bg-action" />}
        <Icon aria-hidden size={14} className={`flex-none ${ICON[status.tone]}`} />
        {status.label}
      </motion.span>
    </AnimatePresence>
  );
}
