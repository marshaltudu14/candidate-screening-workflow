"use client";
import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/shell/AppContext";
import { Pagination } from "@/components/ui/Pagination";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import { useData } from "@/lib/hooks";
import { when } from "@/lib/time";

export function Activity({ openingId }: { openingId: string }) {
  const [page, setPage] = useState(1);
  const { now } = useApp();
  const list = useData(() => api.activity(openingId, { page, page_size: 25 }), `activity-${openingId}-${page}`);
  return (
    <section aria-label="Activity" className="panel">
      {list.loading && <Loading />}
      {list.error && !list.data && <ErrorState error={list.error} retry={list.reload} />}
      {list.data?.total === 0 && <Empty text="Nothing has happened yet." />}
      <ol>
        {list.data?.items.map((entry, index) => (
          <li key={index} className="flex flex-wrap justify-between gap-2 border-b border-line px-4 py-2 last:border-b-0">
            <span className="min-w-0 break-words">
              {entry.candidate_id && (
                <>
                  <Link href={`/candidates/view?id=${entry.candidate_id}`} className="font-semibold">
                    {entry.candidate_name ?? "Name not read"}
                  </Link>
                  {": "}
                </>
              )}
              {entry.text}
            </span>
            <span className="muted tabular-nums">{entry.actor}, {when(entry.at, now)}</span>
          </li>
        ))}
      </ol>
      {list.data && <div className="px-4"><Pagination page={page} pageSize={25} total={list.data.total} onPage={setPage} /></div>}
    </section>
  );
}
