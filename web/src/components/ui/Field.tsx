import { useId, type ReactNode } from "react";

type Control = { id: string; className: string; "aria-invalid": boolean; "aria-describedby": string | undefined };

export function Field({ label, hint, error, children }: {
  label: string; hint?: string; error?: string; children: (control: Control) => ReactNode;
}) {
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="label">{label}</label>
      {children({ id, className: "input", "aria-invalid": !!error, "aria-describedby": note })}
      {note && <p id={note} className={`text-xs ${error ? "text-stop-fg font-semibold" : "muted"}`}>{error || hint}</p>}
    </div>
  );
}
