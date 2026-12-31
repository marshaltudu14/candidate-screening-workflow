"use client";
import Link from "next/link";
import { useState } from "react";
import { OpeningList } from "@/components/openings/OpeningList";
import { PageHeader } from "@/components/shell/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import { useData } from "@/lib/hooks";

export default function OpeningsPage() {
  const [page, setPage] = useState(1);
  const openings = useData(() => api.listOpenings({ page, page_size: 25 }), `openings-${page}`);
  const items = [...(openings.data?.items ?? [])].sort((a, b) => Number(a.status === "closed") - Number(b.status === "closed"));
  return (
    <>
      <PageHeader title="Openings" description="Each job, its calling status and where its candidates stand.">
        {openings.data?.total !== 0 && <Link href="/openings/new" className="btn btn-primary">New opening</Link>}
      </PageHeader>
      {openings.loading && <div className="panel"><Loading /></div>}
      {openings.error && !openings.data && <ErrorState error={openings.error} retry={openings.reload} />}
      {openings.data?.total === 0 && (
        <div className="panel">
          <Empty text="No openings yet. Create one to start uploading resumes.">
            <Link href="/openings/new" className="btn btn-primary">Create an opening</Link>
          </Empty>
        </div>
      )}
      {items.length > 0 && <OpeningList openings={items} />}
      {openings.data && <Pagination page={page} pageSize={25} total={openings.data.total} onPage={setPage} />}
    </>
  );
}
