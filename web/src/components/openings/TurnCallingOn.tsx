import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { willBeCalled } from "@/lib/actions";
import type { Opening, Settings } from "@/lib/api/types";

export function TurnCallingOn({ opening, settings, pending, error, onConfirm, onClose }: {
  opening: Opening; settings?: Settings; pending: boolean; error?: string;
  onConfirm: () => void; onClose: () => void;
}) {
  const count = willBeCalled(opening);
  const waiting = opening.unconfirmed_count;
  const hours = settings ? `between ${settings.window_start} and ${settings.window_end} India time` : "in calling hours";
  return (
    <ConfirmDialog title={`Turn calling on for ${opening.title}?`} confirm="Turn calling on" pending={pending}
      error={error} onClose={onClose} onConfirm={onConfirm}>
      <p>{count} matched {count === 1 ? "candidate" : "candidates"} will be called {hours}.</p>
      {waiting > 0 && (
        <p>{waiting} more will not be called until you confirm they agreed to be contacted.</p>
      )}
    </ConfirmDialog>
  );
}
