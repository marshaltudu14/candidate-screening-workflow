"use client";
import { useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from "recharts";

/** A row links only when the list can show exactly the people it counts. */
type BarRow = { label: string; count: number; share: number; color: string; href?: string };

const ROW = "grid min-h-9 grid-cols-[96px_minmax(0,1fr)_32px_40px] items-center gap-2 rounded-md px-2 no-underline";

/** One horizontal bar per row on a shared scale; the numbers beside them are the table view. */
export function Bars({ rows }: { rows: BarRow[] }) {
  const reduced = useReducedMotion();
  // No load-in animation: bars only ease when a value changes later.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 500);
    return () => clearTimeout(timer);
  }, []);
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="grid gap-2 p-2">
      {rows.map((row) => {
        const cells = (
          <>
            <span>{row.label}</span>
            <span aria-hidden className="h-4 min-w-0">
              <ResponsiveContainer width="100%" height={16} initialDimension={{ width: 1, height: 16 }}>
                <BarChart layout="vertical" data={[row]} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                  <XAxis type="number" domain={[0, max]} hide />
                  <YAxis type="category" dataKey="label" hide />
                  <Bar dataKey="count" fill={row.color} barSize={16} radius={[0, 4, 4, 0]}
                    isAnimationActive={ready && !reduced} animationDuration={200} />
                </BarChart>
              </ResponsiveContainer>
            </span>
            <span className="text-right font-semibold tabular-nums">{row.count}</span>
            <span className="muted text-right tabular-nums">{row.share}%</span>
          </>
        );
        return (
          <li key={row.label}>
            {row.href ? <Link href={row.href} className={`row ${ROW}`}>{cells}</Link> : <div className={ROW}>{cells}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export const share = (count: number, total: number) => (total ? Math.round((count / total) * 100) : 0);
