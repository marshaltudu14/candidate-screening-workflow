import { useId, type ReactNode } from "react";

/** A titled block: the one way pages group things. `flush` lets lists run to the edges. */
export function Card({ title, description, actions, flush, className = "", children }: {
  title: ReactNode; description?: string; actions?: ReactNode; flush?: boolean; className?: string; children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`panel min-w-0 overflow-hidden ${className}`} aria-labelledby={id}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 id={id}>{title}</h2>
          {description && <p className="muted">{description}</p>}
        </div>
        {actions}
      </header>
      {flush ? children : <div className="grid gap-4 p-4 sm:p-5">{children}</div>}
    </section>
  );
}
