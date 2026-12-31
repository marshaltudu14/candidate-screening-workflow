"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useSyncExternalStore } from "react";
import { Actions } from "@/components/candidate/Actions";
import { CallSummary } from "@/components/candidate/CallSummary";
import { candidateName } from "@/components/candidate/CandidateList";
import { Reasons } from "@/components/candidate/Reasons";
import { StatusChip } from "@/components/candidate/StatusChip";
import { Track } from "@/components/candidate/Track";
import { useApp } from "@/components/shell/AppContext";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import type { Candidate } from "@/lib/api/types";
import { save, useAction, useData } from "@/lib/hooks";
import { recallQueue } from "@/lib/queue";
import { explain, phoneText, statusOf, yearsText } from "@/lib/status";
import { clockTime, when } from "@/lib/time";

export default function CandidatePage() {
  return <Suspense fallback={<Loading />}><View /></Suspense>;
}

const never = () => () => {};

function View() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const candidate = useData(() => api.getCandidate(id), `candidate-${id}`);
  const openingId = candidate.data?.opening_id;
  const opening = useData(async () => (openingId ? api.getOpening(openingId) : null), `candidate-opening-${openingId}`);
  const queue = useSyncExternalStore(never, () => JSON.stringify(recallQueue()), () => "null");
  const from = JSON.parse(queue) as ReturnType<typeof recallQueue>;
  // Reached another way, the kept list says nothing about this person.
  const listed = from?.ids.includes(id) ?? false;
  const next = listed ? from!.ids[from!.ids.indexOf(id) + 1] : undefined;
  const back = from && listed ? `${from.path}${from.from}` : "/candidates";

  const gone = candidate.error?.code === "not_found";
  if (gone) {
    return <Empty text={candidate.data ? "This candidate was deleted." : "Not found."}><Link href={back} className="btn">Back to list</Link></Empty>;
  }
  if (candidate.loading) return <div className="panel"><Loading rows={8} /></div>;
  if (!candidate.data) return <ErrorState error={candidate.error!} retry={candidate.reload} />;
  const who = candidate.data;
  return (
    <>
      <PageHeader title={candidateName(who)}>
        {listed && <Link href={back} scroll={false} className="btn">Back to list</Link>}
        {next &&<Link href={`/candidates/view?id=${next}`} className="btn">Next</Link>}
      </PageHeader>
      <Body
        key={who.id}
        who={who}
        opening={opening.data ?? undefined}
        onChanged={() => void candidate.reload()}
        onDeleted={() => router.push(next ? `/candidates/view?id=${next}` : back)}
      />
    </>
  );
}

function Body({ who, opening, onChanged, onDeleted }: {
  who: Candidate; opening?: Awaited<ReturnType<typeof api.getOpening>>; onChanged: () => void; onDeleted: () => void;
}) {
  const { now, maxAttempts } = useApp();
  const status = statusOf(who, now, maxAttempts);
  const nextStep = useRef<HTMLParagraphElement>(null);
  const seen = useRef(who.version);
  const resume = useAction();
  // After a change, take the keyboard to what happens next.
  useEffect(() => {
    if (seen.current !== who.version && document.activeElement === document.body) nextStep.current?.focus();
    seen.current = who.version;
  }, [who.version]);

  const setBy = who.decided_by === "recruiter" ? [...who.history].reverse().find((h) => h.actor !== "System") : undefined;
  const firstCall = who.calls[0];
  const times = [
    who.history[0] ? when(who.history[0].at, now) : null,
    null,
    firstCall ? when(firstCall.started_at, now) : null,
    who.state === "shortlisted" ? when(who.waiting_since, now) : null,
  ];

  return (
    <div className="grid items-start gap-4 pb-16 lg:grid-cols-12 lg:pb-0">
      <aside aria-label="Status and actions" className="panel grid min-w-0 gap-4 p-4 sm:p-5 lg:sticky lg:top-4 lg:order-2 lg:col-span-4">
        <div className="flex flex-wrap items-center gap-2" role="status">
          <StatusChip status={status} />
          {setBy && <span className="muted">Set by {setBy.actor}, {clockTime(setBy.at)}</span>}
        </div>
        <Track status={status} times={times} />
        <p ref={nextStep} tabIndex={-1} className="font-semibold">{explain(who, now, maxAttempts)}</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words">
          <dt className="muted">Opening</dt>
          <dd><Link href={`/openings/view?id=${who.opening_id}`}>{who.opening_title}</Link></dd>
          <dt className="muted">Phone</dt>
          <dd className="tabular-nums">{who.phone ? <a href={`tel:${who.phone.replace(/\s/g, "")}`}>{phoneText(who.phone)}</a> : "None"}</dd>
          <dt className="muted">Email</dt><dd>{who.email ?? "None"}</dd>
          <dt className="muted">Experience</dt>
          <dd>{who.experience_years === null ? "Not found" : yearsText(who.experience_years)}</dd>
          <dt className="muted">Attempts</dt><dd className="tabular-nums">{who.attempts} of {maxAttempts}</dd>
        </dl>
        {who.has_resume && (
          <Button pending={resume.pending}
            onClick={() => void resume.run(async () => save(await api.getResume(who.id)))}>
            Download resume
          </Button>
        )}
        {resume.error && <p role="alert" className="text-stop-fg">{resume.error.message}</p>}
        <Actions candidate={who} opening={opening} onChanged={onChanged} onDeleted={onDeleted} />
      </aside>
      <div className="grid min-w-0 gap-4 lg:order-1 lg:col-span-8">
        <Reasons criteria={who.criteria} rules={opening?.rules} />
        <CallSummary candidate={who} language={opening?.language} now={now} />
        <section className="panel">
          <h2 className="border-b border-line px-4 py-2">History</h2>
          <ol>
            {[...who.history].reverse().map((entry, index) => (
              <li key={index} className="flex flex-wrap justify-between gap-2 border-b border-line px-4 py-2 last:border-b-0">
                <span className="min-w-0 break-words">{entry.text}</span>
                <span className="muted tabular-nums">{entry.actor}, {when(entry.at, now)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
