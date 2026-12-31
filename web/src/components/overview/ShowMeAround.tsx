"use client";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { read, write } from "@/lib/storage";

const STOPS = [
  ["/", "What needs a person"],
  ["/openings/view?id=o-voice&tab=script", "An opening's Hindi call script"],
  ["/openings/view?id=o-nurse&tab=uploads", "Add a sample batch and turn calling on"],
  ["/settings", "Change calling hours and attempts"],
  ["/candidates?state=check", "A Check candidate and the resume lines"],
  ["/openings/view?id=o-voice&state=shortlisted", "Export the shortlist"],
];
const HIDDEN = "screening-demo:tour-closed";

export function ShowMeAround() {
  const [dismissed, setClosed] = useState(false);
  // Read after hydration, so the built page and the first browser render agree.
  const remembered = useSyncExternalStore(() => () => {}, () => read("localStorage", HIDDEN) === "1", () => false);
  if (dismissed || remembered) return null;
  return (
    <section className="panel mb-4 p-4" aria-labelledby="tour">
      <div className="flex items-center justify-between gap-3">
        <h2 id="tour">Show me around</h2>
        <Button onClick={() => { write("localStorage", HIDDEN, "1"); setClosed(true); }}>Close</Button>
      </div>
      <ol className="mt-2 grid list-decimal gap-x-6 gap-y-2 pl-5 sm:grid-cols-2 lg:grid-cols-3">
        {STOPS.map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}
      </ol>
    </section>
  );
}
