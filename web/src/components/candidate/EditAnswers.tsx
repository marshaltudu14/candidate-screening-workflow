"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import type { ApiError } from "@/lib/api/client";
import type { AnswerValue, Candidate } from "@/lib/api/types";

export function EditAnswers({ candidate, pending, error, onSave, onClose }: {
  candidate: Candidate; pending: boolean; error?: ApiError;
  onSave: (answers: { question_id: string; value: AnswerValue }[]) => void; onClose: () => void;
}) {
  const [values, setValues] = useState(candidate.answers.map((a) => a.value));
  const set = (index: number, value: AnswerValue) => setValues(values.map((v, i) => (i === index ? value : v)));
  return (
    <Sheet title="Correct answers" onClose={onClose} side={false} closable={false}>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(candidate.answers.map((a, i) => ({ question_id: a.question_id, value: values[i] })));
        }}
      >
        {candidate.answers.map((answer, index) => (
          <Field key={answer.question_id} label={answer.question}>
            {(control) => {
              const value = values[index];
              if (answer.kind === "yes_no") {
                return (
                  <select {...control} value={value === null ? "" : String(value)}
                    onChange={(e) => set(index, e.target.value === "" ? null : e.target.value === "true")}>
                    <option value="">No answer</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                );
              }
              const numeric = answer.kind === "number";
              return (
                <input
                  {...control}
                  type={numeric ? "number" : "text"}
                  value={value === null ? "" : String(value)}
                  onChange={(e) => set(index, e.target.value === "" ? null : numeric ? Number(e.target.value) : e.target.value)}
                />
              );
            }}
          </Field>
        ))}
        {error && <p role="alert" className="font-semibold text-stop-fg">{error.message}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" writes pending={pending}>Save</Button>
        </div>
      </form>
    </Sheet>
  );
}
