import { Button } from "./Button";

export function Pagination({ page, pageSize, total, onPage }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void;
}) {
  if (total <= pageSize && page === 1) return null;
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 py-2">
      <Button disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="muted tabular-nums">Page {page} of {last}</span>
      <Button disabled={page >= last} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}
