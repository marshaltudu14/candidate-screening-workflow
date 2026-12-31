"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CandidateBrowser } from "@/components/candidate/CandidateBrowser";
import { Activity } from "@/components/openings/Activity";
import { CallScript } from "@/components/openings/CallScript";
import { OpeningControls } from "@/components/openings/OpeningControls";
import { callingText } from "@/components/openings/OpeningList";
import { useApp } from "@/components/shell/AppContext";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { StatCard } from "@/components/ui/StatCard";
import { ErrorState, Loading } from "@/components/ui/States";
import { ConsentBanner } from "@/components/upload/ConsentBanner";
import { UploadPanel } from "@/components/upload/UploadPanel";
import { api } from "@/lib/api";
import type { Opening, State } from "@/lib/api/types";
import { useData } from "@/lib/hooks";

export default function OpeningPage() {
  return <Suspense fallback={<Loading />}><View /></Suspense>;
}

const TABS = [["candidates", "Candidates"], ["uploads", "Uploads"], ["script", "Call script"], ["activity", "Activity"]] as const;
const DOT: Record<string, "signal" | "good" | "ink"> = { "Needs you": "signal", Shortlisted: "good", Calling: "ink" };

function stats(o: Opening): [string, number, State[]][] {
  return [
    ["Needs you", o.counts.check + o.counts.needs_attention, ["check", "needs_attention"]],
    ["Matched", o.counts.matched, ["matched"]], ["Queued", o.counts.queued, ["queued"]],
    ["Calling", o.counts.calling, ["calling"]], ["Shortlisted", o.counts.shortlisted, ["shortlisted"]],
    ["Not matched", o.counts.not_matched, ["not_matched"]], ["Unreachable", o.counts.unreachable, ["unreachable"]],
    ["Not interested", o.counts.not_interested, ["not_interested"]], ["Do not call", o.counts.do_not_call, ["do_not_call"]],
  ];
}

function View() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const tab = params.get("tab") ?? "candidates";
  const { openUpload } = useApp();
  const opening = useData(() => api.getOpening(id), `opening-${id}`);
  if (opening.loading) return <div className="panel"><Loading rows={8} /></div>;
  const o = opening.data;
  if (!o || opening.error?.code === "not_found") return <ErrorState error={opening.error!} retry={opening.reload} />;
  return (
    <>
      <PageHeader
        title={o.title}
        description={`${o.company_name}. ${o.language === "hi" ? "Calls in Hindi." : "Calls in English."} ${callingText(o)}.${o.pending_files > 0 ? ` ${o.pending_files} files still being read.` : ""}`}
      >
        {o.status === "open" && <Button variant={tab === "uploads" ? "secondary" : "primary"} onClick={() => openUpload(o.id)}>Upload resumes</Button>}
      </PageHeader>
      <div className="mb-4 grid gap-4">
        <OpeningControls opening={o} onChanged={() => void opening.reload()} />
        <ConsentBanner opening={o} onDone={() => void opening.reload()} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {stats(o).map(([label, value, states]) => (
            <StatCard key={label} label={label} value={value} dot={DOT[label] ?? "quiet"}
              href={`/openings/view?id=${o.id}&${states.map((s) => `state=${s}`).join("&")}`} />
          ))}
        </div>
        <nav aria-label="Sections" className="flex flex-wrap gap-2">
          {TABS.map(([key, label]) => (
            <Link key={key} href={`/openings/view?id=${o.id}&tab=${key}`} scroll={false}
              aria-current={tab === key ? "page" : undefined} className="pill">
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {tab === "uploads" && (
        <div className="panel p-4 sm:p-5">
          {o.status === "open" ? <UploadPanel openingId={o.id} /> : <p className="muted">This opening is closed. Reopen it to add files.</p>}
        </div>
      )}
      {tab === "script" && <CallScript opening={o} />}
      {tab === "activity" && <Activity openingId={o.id} />}
      {tab === "candidates" && <CandidateBrowser openingId={o.id} onUpload={() => openUpload(o.id)} />}
    </>
  );
}
