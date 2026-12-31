"use client";
import { OpeningForm } from "@/components/openings/OpeningForm";
import { PageHeader } from "@/components/shell/PageHeader";
import { useApp } from "@/components/shell/AppContext";
import { ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import { RARELY, useData } from "@/lib/hooks";

export default function NewOpeningPage() {
  // The form reads kept text from the tab, so it is drawn only once the app is running in the browser.
  const { now } = useApp();
  const server = useData(() => api.getSettings(), "new-opening", { every: RARELY });
  return (
    <>
      <PageHeader title="New opening" description="Say what the job needs and what to ask on the call." />
      <div className="max-w-[720px]">
        {now ? <OpeningForm />
          : server.error ? <ErrorState error={server.error} retry={() => void server.reload()} />
            : <Loading rows={6} />}
      </div>
    </>
  );
}
