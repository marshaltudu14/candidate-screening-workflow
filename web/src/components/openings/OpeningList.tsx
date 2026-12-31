import Link from "next/link";
import type { Opening } from "@/lib/api/types";

export const callingText = (o: Opening) => (o.status === "closed" ? "Closed" : o.calling_on ? "Calling on" : "Calling off");

export function OpeningList({ openings }: { openings: Opening[] }) {
  const columns = "lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_96px_96px_96px]";
  const stats = (o: Opening): [string, number][] => [
    ["Needs you", o.counts.check + o.counts.needs_attention], ["Queued", o.counts.queued], ["Shortlisted", o.counts.shortlisted],
  ];
  return (
    <div className="panel overflow-hidden">
      <div aria-hidden className={`label muted hidden gap-3 border-b border-line px-4 py-2 lg:grid ${columns}`}>
        <span>Opening</span><span>Calling</span><span>Needs you</span><span>Queued</span><span>Shortlisted</span>
      </div>
      <ul>
        {openings.map((o) => (
          <li key={o.id} className="border-b border-line last:border-b-0">
            <Link href={`/openings/view?id=${o.id}`} className={`row grid grid-cols-3 gap-x-3 gap-y-1 px-4 py-3 no-underline ${columns}`}>
              <span className="col-span-2 min-w-0 break-words lg:col-span-1">
                <span className="font-semibold underline">{o.title}</span>
                <span className="muted block">{o.company_name}</span>
              </span>
              <span className="justify-self-end lg:justify-self-start">
                <span className="label inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1">
                  <span aria-hidden className={`h-2 w-2 rounded-full ${o.status === "open" && o.calling_on ? "bg-good-fg" : "bg-line-strong"}`} />
                  {callingText(o)}
                </span>
              </span>
              {stats(o).map(([label, value]) => (
                <span key={label} className="tabular-nums">
                  <span className="label muted block lg:sr-only">{label}</span>
                  {value}
                </span>
              ))}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
