"use client";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import { useData } from "@/lib/hooks";
import { UploadPanel } from "./UploadPanel";

export function UploadSheet({ openingId, onClose }: { openingId?: string; onClose: () => void }) {
  const openings = useData(() => api.listOpenings({ status: "open", page_size: 100 }), "upload-openings");
  const [picked, setPicked] = useState(openingId);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const items = openings.data?.items ?? [];
  // Never chosen for the recruiter: resumes added to the wrong job are screened against the wrong one.
  const current = items.find((o) => o.id === picked);
  const close = () => (sending ? setLeaving(true) : onClose());
  return (
    <Sheet title="Upload resumes" onClose={close}>
      {openings.loading && <Loading />}
      {openings.error && !openings.data && <ErrorState error={openings.error} retry={openings.reload} />}
      {openings.data && items.length === 0 && (
        <Empty text="No openings yet. Create one to start uploading resumes.">
          <Link href="/openings/new" className="btn btn-primary" onClick={onClose}>Create an opening</Link>
        </Empty>
      )}
      {items.length > 0 && (
        <Field label="Opening">
          {(control) => (
            <select {...control} value={current?.id ?? ""} disabled={sending} onChange={(e) => setPicked(e.target.value)}>
              <option value="" disabled>Choose an opening</option>
              {items.map((o) => <option key={o.id} value={o.id}>{o.title}, {o.company_name}</option>)}
            </select>
          )}
        </Field>
      )}
      {current && <UploadPanel key={current.id} openingId={current.id} onOpen={onClose} onSending={setSending} />}
      {leaving && (
        <ConfirmDialog title="Close while files are being sent?" confirm="Close" onClose={() => setLeaving(false)}
          onConfirm={onClose}>
          <p>Sending continues while this tab stays open. You will not see how far it is.</p>
        </ConfirmDialog>
      )}
    </Sheet>
  );
}
