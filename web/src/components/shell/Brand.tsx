import { ListChecks } from "lucide-react";

export function Brand() {
  return (
    <p className="flex items-center gap-2 font-semibold tracking-tight">
      <span aria-hidden className="grid h-7 w-7 flex-none place-items-center rounded-lg bg-action text-on-action">
        <ListChecks size={16} />
      </span>
      Candidate screening
    </p>
  );
}
