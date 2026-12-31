"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import type { ApiError } from "@/lib/api/client";
import type { Candidate } from "@/lib/api/types";
import { formError } from "@/lib/openingForm";

export function EditContact({ candidate, pending, error, onSave, onClose }: {
  candidate: Candidate; pending: boolean; error?: ApiError;
  onSave: (values: { name: string; phone: string; email: string }) => void; onClose: () => void;
}) {
  const [values, setValues] = useState({
    name: candidate.name ?? "", phone: candidate.phone ?? "", email: candidate.email ?? "",
  });
  const fields = [["name", "Name"], ["phone", "Phone"], ["email", "Email"]] as const;
  const message = formError(error, (key) => fields.some(([name]) => name === key));
  return (
    <Sheet title="Edit contact" onClose={onClose} side={false} closable={false}>
      <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); onSave(values); }}>
        {fields.map(([key, label]) => (
          <Field key={key} label={label} error={error?.fields[key]}>
            {(control) => (
              <input
                {...control}
                type={key === "phone" ? "tel" : "text"}
                value={values[key]}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            )}
          </Field>
        ))}
        {message && <p role="alert" className="font-semibold text-stop-fg">{message}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" writes pending={pending}>Save</Button>
        </div>
      </form>
    </Sheet>
  );
}
