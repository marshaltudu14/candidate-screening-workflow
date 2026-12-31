"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { ErrorState, Loading } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { NewUser, User } from "@/lib/api/types";
import { RARELY, useAction, useData } from "@/lib/hooks";
import { formError, validateUser } from "@/lib/openingForm";

const EMPTY: NewUser = { name: "", email: "", password: "" };
const FIELDS = [["name", "Name", "text"], ["email", "Email", "email"], ["password", "Password", "password"]] as const;

/** Who can sign in. Anyone signed in can add or remove others, never themselves or the last one. */
export function Recruiters() {
  const users = useData(() => api.listUsers(), "users");
  const me = useData(() => api.me(), "users-me", { every: RARELY });
  const [values, setValues] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState<User>();
  const add = useAction();
  const remove = useAction();
  const toast = useToast();
  const errors: Record<string, string> = { ...(touched ? validateUser(values) : {}), ...add.error?.fields };
  const failed = formError(add.error, (key) => key in values);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(validateUser(values)).length) return;
    if (!(await add.run(() => api.createUser(values)))) return;
    setValues(EMPTY);
    setTouched(false);
    toast("Recruiter added");
    void users.reload();
  };
  const drop = async () => {
    if (!(await remove.run(() => api.deleteUser(leaving!.id)))) return;
    setLeaving(undefined);
    toast("Recruiter removed");
    void users.reload();
  };

  return (
    <Card title="Recruiters" description="Everyone who can sign in.">
      {users.loading && <Loading rows={2} />}
      {users.error && !users.data && <ErrorState error={users.error} retry={users.reload} />}
      {users.data && (
        <ul className="panel">
          {users.data.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 last:border-b-0">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{user.name}</span>
                <span className="muted block">{user.email}</span>
              </span>
              {user.id === me.data?.id ? <span className="muted">You</span> : users.data!.length > 1 && (
                <Button className="text-stop-fg" writes aria-label={`Remove ${user.name}`}
                  onClick={() => { remove.clear(); setLeaving(user); }}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} noValidate className="grid gap-3">
        <div className="grid items-start gap-3 sm:grid-cols-3">
          {FIELDS.map(([key, label, type]) => (
            <Field key={key} label={label} error={errors[key]} hint={key === "password" ? "At least 10 characters." : undefined}>
              {(control) => (
                <input {...control} type={type} autoComplete={key === "password" ? "new-password" : "off"} value={values[key]}
                  onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
              )}
            </Field>
          ))}
        </div>
        {failed && <p role="alert" className="font-semibold text-stop-fg">{failed}</p>}
        <Button type="submit" className="justify-self-start" writes pending={add.pending}>Add recruiter</Button>
      </form>
      {leaving && (
        <ConfirmDialog danger title={`Remove ${leaving.name}?`} confirm="Remove recruiter" pending={remove.pending}
          error={remove.error?.message} onClose={() => setLeaving(undefined)} onConfirm={() => void drop()}>
          <p>They are signed out and cannot sign in again.</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}
