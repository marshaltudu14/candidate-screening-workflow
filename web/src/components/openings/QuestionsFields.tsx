import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import type { Accept, Language, Question, QuestionKind } from "@/lib/api/types";
import { newQuestionId } from "@/lib/openingForm";

export function QuestionsFields({ questions, language, errors, onChange, onBlur }: {
  questions: Question[]; language: Language; errors: Record<string, string>;
  onChange: (questions: Question[]) => void; onBlur: () => void;
}) {
  const set = (index: number, values: Partial<Question>) =>
    onChange(questions.map((q, i) => (i === index ? { ...q, ...values } : q)));
  const bounds = (accept: Accept) => (accept && !("equals" in accept) ? accept : {});
  const bound = (index: number, key: "min" | "max", text: string) => {
    const next = { ...bounds(questions[index].accept), [key]: text === "" ? undefined : Number(text) };
    set(index, { accept: next.min === undefined && next.max === undefined ? null : next });
  };
  const [retired] = useState(() => new Set<string>());
  return (
    <Card title="Questions" description="Asked on the call. An answer that does not fit goes to you to check.">
      {language === "hi" && <p className="muted">Questions are spoken as typed, so type them in Hindi.</p>}
      {questions.length === 0 && <p className="muted">No questions yet.</p>}
      {questions.map((question, index) => (
        <div key={question.id} className="panel grid gap-3 p-3">
          <Field label={`Question ${index + 1}`} error={errors[`questions.${index}.text`]}>
            {(control) => (
              <input {...control} value={question.text} maxLength={300} onBlur={onBlur}
                onChange={(e) => set(index, { text: e.target.value })} />
            )}
          </Field>
          <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label="Kind of answer">
            {(control) => (
              <select {...control} value={question.kind}
                onChange={(e) => set(index, { kind: e.target.value as QuestionKind, accept: null })}>
                <option value="yes_no">Yes or no</option>
                <option value="number">Number</option>
                <option value="text">Free text</option>
              </select>
            )}
          </Field>
          {question.kind === "yes_no" && (
            <Field label="Acceptable answer">
              {(control) => (
                <select {...control}
                  value={question.accept && "equals" in question.accept ? String(question.accept.equals) : ""}
                  onChange={(e) => set(index, { accept: e.target.value ? { equals: e.target.value === "true" } : null })}>
                  <option value="">Any answer</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              )}
            </Field>
          )}
          {question.kind === "number" && (
            <div className="grid grid-cols-2 gap-3">
              {(["min", "max"] as const).map((key) => (
                <Field key={key} label={key === "min" ? "Lowest accepted" : "Highest accepted"}
                  error={key === "max" ? errors[`questions.${index}.accept`] : undefined}>
                  {(control) => (
                    <input {...control} type="number" value={bounds(question.accept)[key] ?? ""} onBlur={onBlur}
                      onChange={(e) => bound(index, key, e.target.value)} />
                  )}
                </Field>
              ))}
            </div>
          )}
          </div>
          <Button className="justify-self-start" onClick={() => {
            retired.add(question.id);
            onChange(questions.filter((_, i) => i !== index));
          }}>
            Remove question
          </Button>
        </div>
      ))}
      <Button
        className="justify-self-start"
        disabled={questions.length >= 8}
        onClick={() => onChange([...questions, { id: newQuestionId(questions, retired), text: "", kind: "yes_no", accept: null }])}
      >
        Add question
      </Button>
    </Card>
  );
}
