"use client";
import Link from "next/link";
import { CallOutcomes } from "@/components/overview/CallOutcomes";
import { Funnel } from "@/components/overview/Funnel";
import { LiveCalls } from "@/components/overview/LiveCalls";
import { NeedsYou } from "@/components/overview/NeedsYou";
import { ShowMeAround } from "@/components/overview/ShowMeAround";
import { PageHeader } from "@/components/shell/PageHeader";
import { PauseCalling } from "@/components/shell/PauseCalling";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { StatCard } from "@/components/ui/StatCard";
import { api } from "@/lib/api";
import { useData } from "@/lib/hooks";

export default function OverviewPage() {
  const overview = useData(() => api.overview(), "overview");
  const openings = useData(() => api.listOpenings({ page_size: 1 }), "overview-openings");
  const data = overview.data;
  const none = openings.data?.total === 0;
  return (
    <>
      <PageHeader title="Overview" description="What needs you, and what is happening now.">
        {data && <PauseCalling paused={data.paused} onDone={overview.reload} />}
        {!none && <Link href="/openings/new" className="btn btn-primary">New opening</Link>}
      </PageHeader>
      {api.capabilities.demo && <ShowMeAround />}
      {overview.loading && <div className="panel"><Loading rows={8} /></div>}
      {overview.error && !data && <ErrorState error={overview.error} retry={overview.reload} />}
      {data && none && (
        <div className="panel mb-4">
          <Empty text="No openings yet. Create one to start uploading resumes.">
            <Link href="/openings/new" className="btn btn-primary">Create your first opening</Link>
          </Empty>
        </div>
      )}
      {data && (
        <div className="grid items-start gap-4">
          {(data.paused || data.calling_off.length > 0 || data.consent_waiting.length > 0 || data.pending_files > 0) && (
            <ul className="panel grid gap-1 border-l-4 border-l-signal px-4 py-3">
              {data.paused && <li className="font-semibold">All calling is paused.</li>}
              {data.calling_off.map((o) => (
                <li key={o.opening_id}>
                  <Link href={`/openings/view?id=${o.opening_id}`}>{o.title}</Link>: calling is off, {o.waiting} waiting to be called.
                </li>
              ))}
              {data.consent_waiting.map((o) => (
                <li key={`consent-${o.opening_id}`}>
                  <Link href={`/openings/view?id=${o.opening_id}`}>{o.title}</Link>: {o.waiting} waiting for you to confirm
                  they agreed to be contacted.
                </li>
              ))}
              {data.pending_files > 0 && <li>{data.pending_files} files still being read.</li>}
            </ul>
          )}
          <NeedsYou items={data.needs_me} total={data.needs_me_total} />
          <LiveCalls overview={data} />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Needs you" value={data.needs_me_total} dot="signal"
              href="/candidates?state=check&state=needs_attention&sort=waiting" />
            <StatCard label="Calls in progress" value={data.live_calls.length} dot="ink" href="/candidates?state=calling" />
            <StatCard label="Shortlisted" value={data.states.shortlisted} dot="good" href="/candidates?state=shortlisted" />
            <StatCard label="Candidates" value={data.funnel.uploaded} dot="quiet" href="/candidates" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Funnel funnel={data.funnel} />
            <CallOutcomes outcomes={data.call_outcomes} />
          </div>
        </div>
      )}
    </>
  );
}
