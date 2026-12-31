"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { OpeningForm } from "@/components/openings/OpeningForm";
import { PageHeader } from "@/components/shell/PageHeader";
import { ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import type { Opening } from "@/lib/api/types";
import { useData } from "@/lib/hooks";

export default function EditOpeningPage() {
  return <Suspense fallback={<Loading />}><Edit /></Suspense>;
}

function Edit() {
  const id = useSearchParams().get("id") ?? "";
  const opening = useData(() => api.getOpening(id), `edit-${id}`);
  // The form keeps the version it started from, so another person's save is reported, not overwritten.
  const [first, setFirst] = useState<Opening>();
  if (opening.data && opening.data.id !== first?.id) setFirst(opening.data);
  return (
    <>
      <PageHeader title="Edit opening" description="Changes apply to people not yet called." />
      <div className="max-w-[720px]">
        {opening.loading && <Loading rows={6} />}
        {opening.error && !first && <ErrorState error={opening.error} retry={opening.reload} />}
        {first && <OpeningForm key={first.id} opening={first} />}
      </div>
    </>
  );
}
