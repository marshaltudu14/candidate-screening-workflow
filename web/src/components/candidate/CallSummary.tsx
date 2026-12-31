import type { AnswerValue, Call, Candidate, Language } from "@/lib/api/types";
import { when } from "@/lib/time";

const answerText = (value: AnswerValue) =>
  value === null ? "No answer" : typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);

const STATUS: Record<Call["status"], string> = {
  in_progress: "In progress", connected: "Connected", no_answer: "No answer", busy: "Busy",
  failed: "Could not connect", no_result: "No result came back",
};
const OUTCOME = {
  completed: "Completed", call_later: "Asked to be called later", wrong_number: "Wrong number",
  not_interested: "Not interested", do_not_call: "Asked not to be called", wants_person: "Wants a person",
  incomplete: "Ended early",
} as const;

export function CallSummary({ candidate, language, now }: { candidate: Candidate; language?: Language; now: number }) {
  return (
    <>
      {candidate.answers.length > 0 && (
        <section className="panel">
          <h2 className="border-b border-line px-4 py-2">Answers</h2>
          <dl>
            {candidate.answers.map((answer) => (
              <div key={answer.question_id} className="grid gap-1 border-b border-line px-4 py-3 last:border-b-0">
                <dt className="muted" lang={language}>{answer.question}</dt>
                <dd className="reading">
                  <span className="font-semibold">{answerText(answer.value)}</span>
                  {answer.accepted === false && (
                    <span className="label ml-2 inline-flex items-center gap-1">
                      <span aria-hidden className="h-2 w-2 rounded-full bg-signal" />Does not fit
                    </span>
                  )}
                  {answer.original_value !== null && (
                    <span className="muted block text-xs">Corrected. Heard as: {answerText(answer.original_value)}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className="panel">
        <h2 className="border-b border-line px-4 py-2">Calls</h2>
        {candidate.calls.length === 0 && <p className="muted p-4">No call yet.</p>}
        <ol>
          {[...candidate.calls].reverse().map((call) => (
            <li key={call.id} className="grid gap-2 border-b border-line px-4 py-3 last:border-b-0">
              <p className="font-semibold">
                {call.outcome ? OUTCOME[call.outcome] : STATUS[call.status]}
                <span className="muted font-normal tabular-nums">
                  {" "}{when(call.started_at, now)}
                  {call.duration_seconds !== null && `, ${call.duration_seconds} seconds`}
                </span>
                {call.simulated && <span className="label muted ml-2">Simulated</span>}
              </p>
              {call.failure_reason && <p>{call.failure_reason}</p>}
              {/* Summaries and transcripts come back in English, whatever the call's language. */}
              {call.summary && <p className="reading">{call.summary}</p>}
              {call.transcript.length === 0 ? <p className="muted">No conversation.</p> : (
                <details>
                  <summary className="min-h-9 cursor-pointer font-semibold">Transcript</summary>
                  <ul className="mt-2 grid gap-2">
                    {call.transcript.map((line, index) => (
                      <li key={index}>
                        <span className="label muted">{line.role === "agent" ? "Assistant" : "Candidate"}</span>
                        <p className="reading">{line.en_text}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
