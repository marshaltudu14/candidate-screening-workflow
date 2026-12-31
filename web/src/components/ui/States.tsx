import Link from "next/link";
import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api/client";
import { Button } from "./Button";

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-2 p-4">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-10" />)}
    </div>
  );
}

export function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 px-4 py-10 text-center">
      <p className="muted">{text}</p>
      {children}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: ApiError; retry: () => void }) {
  if (error.code === "not_signed_in") return <NoPermission />;
  if (error.code === "not_found") {
    return <Empty text="Not found."><Link href="/" className="btn">Go to Overview</Link></Empty>;
  }
  return (
    <div role="alert" className="grid justify-items-start gap-3 p-4">
      <p className="font-semibold text-stop-fg">{error.message}</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}

function NoPermission() {
  return (
    <Empty text="Sign in to see candidates.">
      <Link href="/login" className="btn btn-primary">Sign in</Link>
    </Empty>
  );
}
