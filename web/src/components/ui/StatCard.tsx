import Link from "next/link";

const DOTS = { signal: "bg-signal", good: "bg-good-fg", ink: "bg-action", quiet: "bg-line-strong" };

export function StatCard({ label, value, href, dot }: {
  label: string; value: number; href: string; dot: keyof typeof DOTS;
}) {
  return (
    <Link href={href} scroll={false} className="panel row grid gap-1 p-4 no-underline">
      <span className="label muted flex items-center gap-2">
        <span aria-hidden className={`h-2 w-2 flex-none rounded-full ${DOTS[dot]}`} />
        {label}
      </span>
      <span className="text-[32px] leading-10 font-semibold tracking-tight tabular-nums">{value}</span>
    </Link>
  );
}
