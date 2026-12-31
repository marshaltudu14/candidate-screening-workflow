"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { formError, validatePassword } from "@/lib/openingForm";

const EMPTY = { current: "", new: "" };

export function ChangePassword() {
  const [values, setValues] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const { run, pending, error } = useAction();
  const toast = useToast();
  const errors: Record<string, string> = { ...(touched ? validatePassword(values) : {}), ...error?.fields };
  const failed = formError(error, (key) => key in values);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(validatePassword(values)).length) return;
    if (!(await run(() => api.changePassword(values)))) return;
    setValues(EMPTY);
    setTouched(false);
    toast("Password changed. You are signed out everywhere else.");
  };

  const field = (key: "current" | "new", label: string, autoComplete: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[key]}>
      {(control) => (
        <input {...control} type="password" autoComplete={autoComplete} maxLength={200} value={values[key]}
          onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
      )}
    </Field>
  );

  return (
    <Card title="Your password" description="Changing it signs you out on your other devices.">
      <form onSubmit={submit} noValidate className="grid gap-3">
        <div className="grid items-start gap-3 sm:grid-cols-2">
          {field("current", "Current password", "current-password")}
          {field("new", "New password", "new-password", "At least 10 characters.")}
        </div>
        {failed && <p role="alert" className="font-semibold text-stop-fg">{failed}</p>}
        <Button type="submit" className="justify-self-start" writes pending={pending}>Change password</Button>
      </form>
    </Card>
  );
}
