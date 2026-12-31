"use client";
import Link from "next/link";
import { useState } from "react";
import { CandidateList } from "@/components/candidate/CandidateList";
import { Empty } from "@/components/ui/States";
import type { Overview } from "@/lib/api/types";

export function NeedsYou({ items, total }: { items: Overview["needs_me"]; total: number }) {
  // While the pointer or the keyboard is in the list, updates wait, so a row never moves under it.
  const [held, setHeld] = useState<{ items: Overview["needs_me"]; total: number }>();
  const hold = () => setHeld((old) => old ?? { items, total });
  const shown = held ?? { items, total };
  return (
    <section className="panel overflow-hidden" aria-labelledby="needs-you">
      <h2 id="needs-you" className="border-b border-line px-4 py-3">
        Needs you <span className="muted tabular-nums">{shown.total}</span>
      </h2>
      <p role="status" className="sr-only">{total} waiting for you</p>
      {shown.items.length === 0 ? <Empty text="Nothing needs you. New items appear here." /> : (
        <div
          onPointerEnter={hold}
          onPointerLeave={() => setHeld(undefined)}
          onFocus={hold}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setHeld(undefined); }}
        >
          <CandidateList candidates={shown.items} />
        </div>
      )}
      {shown.total > shown.items.length && (
        <p className="border-t border-line px-4 py-2">
          <Link href="/candidates?state=check&state=needs_attention&sort=waiting">
            See all {shown.total} waiting
          </Link>
        </p>
      )}
    </section>
  );
}
