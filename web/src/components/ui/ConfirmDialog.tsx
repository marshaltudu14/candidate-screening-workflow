import type { ReactNode } from "react";
import { Button } from "./Button";
import { Sheet } from "./Sheet";

export function ConfirmDialog({ title, confirm, danger, pending, error, onConfirm, onClose, children }: {
  title: string; confirm: string; danger?: boolean; pending?: boolean; error?: string;
  onConfirm: () => void; onClose: () => void; children?: ReactNode;
}) {
  return (
    <Sheet title={title} onClose={onClose} side={false} closable={false}>
      {children}
      {error && <p role="alert" className="text-stop-fg font-semibold">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} pending={pending} writes onClick={onConfirm}>{confirm}</Button>
      </div>
    </Sheet>
  );
}
