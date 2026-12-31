"use client";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import type { Opening } from "@/lib/api/types";
import { useData } from "@/lib/hooks";
import { inputOf } from "@/lib/openingForm";

/** What the assistant says and knows on this opening's calls, to read without opening the form. */
export function CallScript({ opening }: { opening: Opening }) {
  const script = useData(() => api.scriptPreview(inputOf(opening)), `script-${opening.id}-${opening.version}`);
  const words = (title: string, text: string) => (
    <section className="grid gap-1">
      <h3>{title}</h3>
      {text ? <p className="reading whitespace-pre-line">{text}</p> : <p className="muted">None added.</p>}
    </section>
  );
  return (
    <Card
      title="Call script"
      description={opening.language === "hi" ? "Calls are made in Hindi." : "Calls are made in English."}
      actions={<Link href={`/openings/edit?id=${opening.id}`} className="btn">Edit call script</Link>}
    >
      <section className="grid gap-1">
        <h3>What will be said</h3>
        <p className="muted">The name shown is a sample. Each call uses the candidate&apos;s own name.</p>
        {script.loading && <Loading />}
        {script.error && !script.data && <ErrorState error={script.error} retry={script.reload} />}
        {script.data && (
          <ol className="grid gap-2 rounded-lg bg-surface-2 p-4" lang={opening.language} aria-label="What will be said">
            {script.data.lines.map((line, index) => <li key={index} className="reading">{line}</li>)}
          </ol>
        )}
      </section>
      {words("Instructions for the assistant", opening.assistant_instructions)}
      {words("Answers to common questions", opening.faq)}
      <section className="grid gap-1">
        <h3>Questions</h3>
        {opening.questions.length === 0 ? <p className="muted">None added.</p> : (
          <ol className="grid list-decimal gap-1 pl-5" lang={opening.language}>
            {opening.questions.map((q) => <li key={q.id} className="reading">{q.text}</li>)}
          </ol>
        )}
      </section>
    </Card>
  );
}
