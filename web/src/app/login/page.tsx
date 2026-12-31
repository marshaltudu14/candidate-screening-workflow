"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Brand } from "@/components/shell/Brand";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { safeNext } from "@/lib/safeNext";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { run, pending, error } = useAction();
  const open = !api.capabilities.needsSignIn;
  useEffect(() => { if (open) router.replace("/"); }, [open, router]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await run(() => api.login(email, password))) {
      router.replace(safeNext(new URLSearchParams(location.search).get("next")));
    }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-4 px-4">
      <div className="grid justify-items-center gap-3 text-center">
        <Brand />
        <h1>Sign in</h1>
      </div>
      <form onSubmit={submit} className="panel grid gap-4 p-6">
        <Field label="Email">
          {(control) => <input {...control} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password">
          {(control) => <input {...control} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        {error && (
          <p role="alert" className="font-semibold text-stop-fg">
            {error.code === "offline" ? "No connection. Try again." : error.message}
          </p>
        )}
        <Button type="submit" variant="primary" writes pending={pending}>{pending ? "Signing in" : "Sign in"}</Button>
      </form>
    </main>
  );
}
