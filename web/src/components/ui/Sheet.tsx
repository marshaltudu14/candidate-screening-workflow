"use client";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/** A dialog that traps focus, closes on Escape and returns focus, using the browser's own behaviour. */
export function Sheet({ title, onClose, children, side = true, closable = true }: {
  title: string; onClose: () => void; children: ReactNode; side?: boolean;
  /** False where the content has its own Cancel, so there are not two ways out side by side. */
  closable?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduced = useReducedMotion();
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    // The browser returns focus only when a dialog closes while still on the page, so it is done here.
    return () => {
      dialog?.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  const shape = side
    ? "m-auto max-h-[90dvh] w-[calc(100%-32px)] max-w-[720px] rounded-xl"
    : "m-auto max-h-[90dvh] w-[calc(100%-32px)] max-w-md rounded-xl";
  return (
    <dialog ref={ref} aria-labelledby={id} className={`p-0 ${shape}`} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <motion.div
        className="grid gap-4 p-4 sm:p-6"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0 : 0.26, ease: [0.2, 0, 0, 1] }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id={id}>{title}</h2>
          {closable && <button type="button" className="btn" onClick={onClose}>Close</button>}
        </div>
        {children}
      </motion.div>
    </dialog>
  );
}
