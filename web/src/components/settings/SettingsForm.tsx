"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { Settings } from "@/lib/api/types";
import { useAction } from "@/lib/hooks";
import { EARLIEST, formError, LATEST, mergeSettings, shortensRetention, validateSettings } from "@/lib/openingForm";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// A list, not the browser's time picker, which highlights in blue.
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`)
  .filter((t) => t >= EARLIEST && t <= LATEST);

export function SettingsForm({ saved, onSaved }: { saved: Settings; onSaved: () => void }) {
  const [base, setBase] = useState(saved);
  const [values, setValues] = useState(saved);
  const [changed, setChanged] = useState(false);
  const [touched, setTouched] = useState(false);
  const { run, pending, error, clear } = useAction();
  const toast = useToast();
  const errors = { ...(touched ? validateSettings(values) : {}), ...error?.fields };
  const failed = formError(error, (key) => key in values);
  const [asking, setAsking] = useState(false);

  // A newer save arrived: take it, but keep what was changed here and say so.
  if (saved.version !== base.version) {
    const mine = mergeSettings(base, values, saved);
    setBase(saved);
    setValues(mine);
    setChanged(JSON.stringify(mine) !== JSON.stringify(saved));
    // The notice below replaces the refusal that may have brought the newer version.
    clear();
  }

  const store = async () => {
    let stored: Settings | undefined;
    if (await run(async () => { stored = await api.putSettings(values); })) {
      setBase(stored!);
      setValues(stored!);
      setChanged(false);
      toast("Settings saved");
    }
    setAsking(false);
    onSaved();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(validateSettings(values)).length) return;
    if (shortensRetention(base.retention_days, values.retention_days)) setAsking(true);
    else await store();
  };

  const time = (key: "window_start" | "window_end", label: string) => (
    <Field label={label} error={errors[key]}>
      {(control) => (
        <select {...control} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })}>
          {(TIMES.includes(values[key]) ? TIMES : [...TIMES, values[key]].sort()).map((t) => <option key={t}>{t}</option>)}
        </select>
      )}
    </Field>
  );
  const number = (key: "max_attempts" | "retry_gap_minutes" | "max_parallel" | "retention_days", label: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[key]}>
      {(control) => (
        <input {...control} type="number" value={Number.isNaN(values[key]) ? "" : values[key]}
          onChange={(e) => setValues({ ...values, [key]: e.target.valueAsNumber })} />
      )}
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      {changed && (
        <p role="status" className="panel border-l-4 border-l-signal px-4 py-3">
          Someone else saved the settings while you were editing. Your changes are kept and the rest is updated.
          Check them, then save.
        </p>
      )}
      <Card title="Calling hours" description="Calls are made only in this window, on these days.">
        <div className="grid grid-cols-2 gap-4">
          {time("window_start", "Calls start (India time)")}
          {time("window_end", "Calls end (India time)")}
        </div>
        <fieldset>
          <legend className="label mb-1">Calling days</legend>
          <div className="flex flex-wrap gap-x-4">
            {DAYS.map((day, index) => (
              <label key={day} className="flex min-h-11 items-center gap-2 lg:min-h-9">
                <input type="checkbox" className="check" checked={values.days.includes(index + 1)}
                  aria-invalid={!!errors.days}
                  onChange={(e) => setValues({
                    ...values,
                    days: e.target.checked ? [...values.days, index + 1].sort() : values.days.filter((d) => d !== index + 1),
                  })} />
                {day}
              </label>
            ))}
          </div>
          {errors.days && <p className="text-xs font-semibold text-stop-fg">{errors.days}</p>}
        </fieldset>
      </Card>
      <Card title="Attempts" description="How often a candidate is tried, and how many calls run together.">
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {number("max_attempts", "Attempts per candidate", "From 1 to 5.")}
          {number("retry_gap_minutes", "Minutes between attempts", "From 15 to 1440.")}
          {number("max_parallel", "Calls at the same time", "From 1 to 20.")}
        </div>
      </Card>
      <Card title="Records" description="How long resumes and transcripts are kept.">
        <p>
          For candidates unchanged for longer than this, the resume file, resume text and call transcripts are
          permanently deleted. Answers and summaries are kept.
        </p>
        <div className="max-w-xs">
          {number("retention_days", "Days to keep resumes and transcripts", "From 0 to 3650. 0 keeps them.")}
        </div>
      </Card>
      <p className="muted">
        Every call says it is an AI assistant, anyone who asks is not called again, and nobody is rejected automatically.
        These cannot be changed.
      </p>
      {failed && <p role="alert" className="font-semibold text-stop-fg">{failed}</p>}
      <div className="panel flex flex-wrap justify-end gap-2 px-4 py-3">
        <Button onClick={() => { setValues(base); setChanged(false); setTouched(false); clear(); }}>Cancel</Button>
        <Button type="submit" variant="primary" writes pending={pending}>Save settings</Button>
      </div>
      {asking && (
        <ConfirmDialog danger title={`Delete after ${values.retention_days} days?`} confirm="Save and delete older files"
          pending={pending} onClose={() => setAsking(false)} onConfirm={() => void store()}>
          <p>
            Candidates unchanged for more than {values.retention_days} days lose their resume file, resume text and call
            transcripts. This cannot be undone. Answers and summaries are kept.
          </p>
        </ConfirmDialog>
      )}
    </form>
  );
}
