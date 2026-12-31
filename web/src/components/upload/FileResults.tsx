import { Check, Copy, FileX, Loader, RefreshCw, Trash2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Pagination } from "@/components/ui/Pagination";
import type { FileStatus, Upload, UploadFile } from "@/lib/api/types";

const LABELS: Record<FileStatus, [string, LucideIcon, string]> = {
  waiting: ["Waiting", Loader, "muted"],
  reading: ["Reading", Loader, "muted"],
  added: ["Added", Check, "text-good-fg"],
  updated: ["Updated", RefreshCw, "text-good-fg"],
  duplicate: ["Already uploaded", Copy, "muted"],
  unreadable: ["Could not read", FileX, "text-signal"],
  rejected: ["Not accepted", FileX, "text-signal"],
};

const DELETED: [string, LucideIcon, string] = ["Deleted", Trash2, "muted"];
/** Never read: already held, or a kind of file that is not accepted. */
const SKIPPED: FileStatus[] = ["duplicate", "rejected"];
const PAGE = 25;

export function FileResults({ upload, onOpen }: { upload: Upload; onOpen?: () => void }) {
  const [page, setPage] = useState(1);
  const unread = (f: UploadFile) => f.status === "waiting" || f.status === "reading";
  const total = upload.files.length;
  const toRead = upload.files.filter((f) => !SKIPPED.includes(f.status));
  const left = toRead.filter(unread).length;
  return (
    <section aria-label="Files" className="grid gap-2">
      <p role="status" className="font-semibold tabular-nums">
        {left > 0 ? `${toRead.length - left} of ${toRead.length} read` : `${total} ${total === 1 ? "file" : "files"} finished`}
      </p>
      {!upload.contact_confirmed && <p className="muted">These candidates will not be called until someone confirms they agreed.</p>}
      <ul className="panel">
        {upload.files.slice((page - 1) * PAGE, page * PAGE).map((file) => {
          const [label, Icon, tone] = file.deleted ? DELETED : LABELS[file.status];
          return (
            <li key={file.id} className="grid gap-1 border-b border-line px-3 py-2 last:border-b-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-all">
                  {file.candidate_id
                    ? <Link href={`/candidates/view?id=${file.candidate_id}`} onClick={onOpen}>{file.filename}</Link>
                    : file.filename || "File"}
                </span>
                <span className="label inline-flex items-center gap-1"><Icon aria-hidden size={14} className={tone} />{label}</span>
              </div>
              {file.message && !file.deleted && <p className="muted">{file.message}</p>}
            </li>
          );
        })}
      </ul>
      <Pagination page={page} pageSize={PAGE} total={total} onPage={setPage} />
    </section>
  );
}
