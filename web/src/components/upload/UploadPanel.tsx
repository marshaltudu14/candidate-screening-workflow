"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/Toast";
import { useApp } from "@/components/shell/AppContext";
import { api } from "@/lib/api";
import { useAction, useData } from "@/lib/hooks";
import { when } from "@/lib/time";
import { ConsentBanner } from "./ConsentBanner";
import { FileDrop } from "./FileDrop";
import { FileResults } from "./FileResults";

const PAGE = 10;

export function UploadPanel({ openingId, onOpen, onSending }: {
  openingId: string; onOpen?: () => void; onSending?: (sending: boolean) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [sent, setSent] = useState<{ done: number; total: number }>();
  const [chosen, setChosen] = useState<File[]>([]);
  const [page, setPage] = useState(1);
  const { run, pending, error } = useAction();
  const toast = useToast();
  const { now } = useApp();
  const uploads = useData(() => api.listUploads(openingId, { page, page_size: PAGE }), `uploads-${openingId}-${page}`, { keep: true });
  // On the opening's own page the confirmation sits above the tabs, so it is drawn here only in the upload box.
  const opening = useData(() => api.getOpening(openingId), `upload-opening-${openingId}`);

  const send = async (files: File[]) => {
    setChosen(files);
    // Warn before the tab closes while files are on their way, also when this box has been closed.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    if (!api.demo) {
      window.addEventListener("beforeunload", warn);
      onSending?.(true);
    }
    const ok = await run(() => api.demo
      ? api.demo.addSampleBatch(openingId, confirmed)
      : api.uploadFiles(openingId, files, confirmed, (done, total) => setSent({ done, total })));
    window.removeEventListener("beforeunload", warn);
    onSending?.(false);
    setSent(undefined);
    if (ok) {
      setChosen([]);
      setPage(1);
      toast("Files received. You can leave this page.");
      void uploads.reload();
    }
  };

  return (
    <div className="grid gap-4">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="check" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>
          These candidates have agreed to be contacted about this job.
          <span className="muted block">Without this, resumes are screened but nobody is called.</span>
        </span>
      </label>
      {api.capabilities.canUpload ? (
        <FileDrop disabled={pending} onFiles={(files) => files.length && void send(files)} />
      ) : (
        <div className="grid justify-items-start gap-2">
          <Button variant="primary" writes pending={pending} onClick={() => void send([])}>Add sample resumes</Button>
          <p className="muted">The demo uses invented resumes. Your own files are never taken.</p>
        </div>
      )}
      {sent && <p role="status" className="tabular-nums">Sending {sent.done} of {sent.total}. Keep this tab open.</p>}
      {error && (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="font-semibold text-stop-fg">{error.message}</p>
          {chosen.length > 0 && <Button onClick={() => void send(chosen)}>Retry</Button>}
        </div>
      )}
      {onOpen && opening.data && <ConsentBanner opening={opening.data} onDone={() => void opening.reload()} />}
      {uploads.error && <p role="alert" className="text-stop-fg">{uploads.error.message}</p>}
      {uploads.data?.items.map((upload, index) => (page === 1 && index === 0 ? (
        <FileResults key={upload.id} upload={upload} onOpen={onOpen} />
      ) : (
        <details key={upload.id}>
          <summary className="min-h-9 cursor-pointer font-semibold">
            Added {when(upload.created_at, now)}, {upload.files.length} {upload.files.length === 1 ? "file" : "files"}
          </summary>
          <div className="mt-2"><FileResults upload={upload} onOpen={onOpen} /></div>
        </details>
      )))}
      {uploads.data && <Pagination page={page} pageSize={PAGE} total={uploads.data.total} onPage={setPage} />}
    </div>
  );
}
