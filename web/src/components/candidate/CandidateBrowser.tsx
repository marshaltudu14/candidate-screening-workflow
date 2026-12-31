"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { SearchBox } from "./SearchBox";
import { Pagination } from "@/components/ui/Pagination";
import { Sheet } from "@/components/ui/Sheet";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import type { State } from "@/lib/api/types";
import { useData } from "@/lib/hooks";
import { CandidateList } from "./CandidateList";

const STEPS: [string, string][] = [
  ["", "All"], ["check,needs_attention", "Needs you"], ["matched", "Matched"], ["queued", "Queued"],
  ["calling", "Calling"], ["shortlisted", "Shortlisted"], ["check", "Check"], ["not_matched", "Not matched"],
  ["unreachable", "Unreachable"], ["not_interested", "Not interested"], ["do_not_call", "Do not call"],
];

/** A filtered, paged list whose filters live in the address. */
export function CandidateBrowser({ openingId, onUpload }: { openingId?: string; onUpload?: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [sheet, setSheet] = useState(false);
  const opening = openingId ?? params.get("opening") ?? "";
  const states = params.getAll("state").flatMap((s) => s.split(",")).filter(Boolean) as State[];
  const q = params.get("q") ?? "";
  const sort = (params.get("sort") ?? "recent") as "score" | "waiting" | "recent";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const openings = useData(() => api.listOpenings({ page_size: 100 }), "filter-openings");
  const list = useData(
    () => api.listCandidates({ opening_id: opening || undefined, state: states, q: q || undefined, sort, page, page_size: 25 }),
    `list-${opening}-${states.join()}-${q}-${sort}-${page}`,
    // The rows already shown stay until the new ones arrive.
    { keep: true },
  );

  const change = (values: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(values)) {
      next.delete(key);
      const items = key === "state" ? value.split(",") : [value];
      for (const item of items) if (item) next.append(key, item);
    }
    if (!("page" in values)) next.delete("page");
    router.replace(`${path}?${next}`, { scroll: false });
  };
  const [cleared, setCleared] = useState(0);
  const clear = () => {
    setCleared(cleared + 1);
    change({ state: "", q: "", opening: openingId ? params.get("opening") ?? "" : "", sort: "" });
  };
  const filtered = states.length > 0 || !!q || (!openingId && !!opening);
  const step = states.join(",");

  const stepName = STEPS.find(([value]) => value === step)?.[1];

  const filters = (
    <>
      {/* On a narrow screen the step is chosen here, so there is one filter control. */}
      <div className="lg:hidden">
        <Field label="Step">
          {(control) => (
            <select {...control} value={step} onChange={(e) => change({ state: e.target.value })}>
              {STEPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          )}
        </Field>
      </div>
      {!openingId && (
        <Field label="Opening">
          {(control) => (
            <select {...control} value={opening} onChange={(e) => change({ opening: e.target.value })}>
              <option value="">All openings</option>
              {openings.data?.items.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          )}
        </Field>
      )}
      <Field label="Sort by">
        {(control) => (
          <select {...control} value={sort} onChange={(e) => change({ sort: e.target.value })}>
            <option value="recent">Latest change</option>
            <option value="waiting">Waiting longest</option>
            <option value="score">Best match</option>
          </select>
        )}
      </Field>
    </>
  );

  return (
    <div className="grid gap-3">
      {sheet && (
        <Sheet title="Filters" side={false} onClose={() => setSheet(false)}>
          <div className="grid gap-3">{filters}</div>
        </Sheet>
      )}
      <section aria-label="Candidates" className="panel overflow-hidden">
        <div className="grid gap-3 border-b border-line p-4">
          {/* The chips scroll inside their own row on a narrow screen; the page never does. */}
          <div role="group" aria-label="Step" className="scroll-row hidden flex-wrap gap-2 p-1 lg:flex">
            {STEPS.map(([value, label]) => (
              <button key={value} type="button" className="pill" aria-pressed={value === step}
                onClick={() => change({ state: value })}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-48">
              <SearchBox key={cleared} start={q} onSearch={(text) => change({ q: text })} />
            </div>
            <div className="hidden gap-3 lg:flex">{filters}</div>
            <Button className="lg:hidden" onClick={() => setSheet(true)}>{step ? `Filters: ${stepName ?? "chosen"}` : "Filters"}</Button>
            {/* With nothing found, the button sits in the empty message instead. */}
            {filtered && list.data?.items.length !== 0 && <Button onClick={clear}>Clear filters</Button>}
          </div>
        </div>
        {list.loading && <Loading rows={6} />}
        {list.error && !list.data && <ErrorState error={list.error} retry={list.reload} />}
        {list.data && list.data.items.length === 0 && (
          filtered
            ? <Empty text="No candidates match these filters."><Button onClick={clear}>Clear filters</Button></Empty>
            : <Empty text="No candidates yet.">{onUpload && <Button onClick={onUpload}>Upload resumes</Button>}</Empty>
        )}
        {list.data && list.data.items.length > 0 && <CandidateList candidates={list.data.items} showOpening={!openingId} />}
      </section>
      {list.data && (
        <Pagination page={page} pageSize={25} total={list.data.total} onPage={(next) => change({ page: String(next) })} />
      )}
    </div>
  );
}
