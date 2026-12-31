"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { Language, Opening, OpeningInput, PreviewCounts } from "@/lib/api/types";
import { useAction, useLeaveGuard } from "@/lib/hooks";
import { EMPTY_OPENING, formError, inputOf, parseSkills, skillsText, validateOpening } from "@/lib/openingForm";
import { read, remove, write } from "@/lib/storage";
import { QuestionsFields } from "./QuestionsFields";
import { RulesFields } from "./RulesFields";
import { SkillsInput } from "./SkillsInput";

type Draft = { values: OpeningInput; must: string; good: string };

const draftOf = (values: OpeningInput): Draft => ({
  values, must: skillsText(values.must_have), good: skillsText(values.good_to_have),
});

export function OpeningForm({ opening }: { opening?: Opening }) {
  const router = useRouter();
  const toast = useToast();
  const key = `opening-draft:${opening?.id ?? "new"}`;
  const version = opening?.version ?? 0;
  const [start] = useState(() => draftOf(opening ? inputOf(opening) : EMPTY_OPENING));
  const [draft, setDraft] = useState<Draft>(() => {
    // Text typed before a sign-in or reload is kept in this tab, for the version it was typed on only.
    try {
      const kept = JSON.parse(read("sessionStorage", key) ?? "null");
      if (kept?.version === version) return kept.draft;
    } catch {}
    return start;
  });
  // The fields left so far; "*" once saving was tried, so every message shows.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set<string>());
  const [preview, setPreview] = useState<string[]>();
  const [moves, setMoves] = useState<PreviewCounts>();
  const [leaving, setLeaving] = useState<string>();
  const { run, pending, error } = useAction();
  const script = useAction();
  const form = useRef<HTMLFormElement>(null);

  const input: OpeningInput = { ...draft.values, must_have: parseSkills(draft.must), good_to_have: parseSkills(draft.good) };
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  const local = Object.entries(validateOpening(input)).filter(([field]) => touched.has("*") || touched.has(field));
  const errors: Record<string, string> = { ...Object.fromEntries(local), ...error?.fields };
  const set = (values: Partial<OpeningInput>) => setDraft({ ...draft, values: { ...draft.values, ...values } });
  const blur = (...fields: string[]) => { if (dirty) setTouched((old) => new Set([...old, ...fields])); };
  const back = opening ? `/openings/view?id=${opening.id}` : "/openings";

  useEffect(() => {
    if (!dirty) return remove("sessionStorage", key);
    write("sessionStorage", key, JSON.stringify({ version, draft }));
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, dirty, key, version]);
  useLeaveGuard(dirty, setLeaving);

  const leave = (to: string) => {
    remove("sessionStorage", key);
    router.push(to);
  };

  const store = async () => {
    let saved: Opening | undefined;
    if (await run(async () => {
      saved = opening
        ? await api.updateOpening(opening.id, { ...input, version: opening.version })
        : await api.createOpening(input);
    })) {
      remove("sessionStorage", key);
      toast(moves ? `Saved. ${moves.moving} candidates moved.` : "Saved");
      router.push(`/openings/view?id=${saved!.id}`);
    }
    setMoves(undefined);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(new Set(["*"]));
    if (Object.keys(validateOpening(input)).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const total = opening ? Object.values(opening.counts).reduce((a, b) => a + b, 0) : 0;
    if (!opening || total === 0) return void store();
    let counts: PreviewCounts | undefined;
    if (!(await run(async () => { counts = await api.previewOpening(opening.id, input); }))) return;
    if (counts!.moving > 0) setMoves(counts);
    else void store();
  };

  const hindi = draft.values.language === "hi";
  const text = (name: "title" | "company_name", label: string) => (
    <Field label={label} error={errors[name]}>
      {(control) => <input {...control} value={draft.values[name]} maxLength={120} onBlur={() => blur(name)} onChange={(e) => set({ [name]: e.target.value })} />}
    </Field>
  );
  const optional = (name: "location" | "education", label: string) => (
    <Field label={label} error={errors[name]}>
      {(control) => <input {...control} value={draft.values[name] ?? ""} onChange={(e) => set({ [name]: e.target.value || null })} />}
    </Field>
  );
  const skills = (name: "must" | "good", label: string, field: "must_have" | "good_to_have") => (
    <Field label={label} hint="Press Enter after each. Add other names for a skill after commas." error={errors[field]}>
      {(control) => <SkillsInput {...control} value={draft[name]} onBlur={() => blur(field)}
        onChange={(value) => setDraft((old) => ({ ...old, [name]: value }))} />}
    </Field>
  );

  const long = (name: "call_context" | "assistant_instructions" | "faq", label: string, max: number, hint?: string, hi?: string) => (
    <Field label={label} hint={hindi ? [hint, hi].filter(Boolean).join(" ") : hint} error={errors[name]}>
      {(control) => (
        <textarea {...control} rows={4} maxLength={max} value={draft.values[name]} onBlur={() => blur(name)}
          onChange={(e) => set({ [name]: e.target.value })} />
      )}
    </Field>
  );
  const shown = /^(title|company_name|location|education|min_years|must_have|good_to_have|not_matched_below|call_context|assistant_instructions|faq|questions\.\d+\.(text|accept))$/;
  const failed = formError(error, (field) => shown.test(field));

  return (
    <form ref={form} onSubmit={submit} noValidate className="grid gap-4">
      <Card title="Role" description="The job and who it is for.">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {text("title", "Job title")}
          {text("company_name", "Company name")}
          {optional("location", "Location (optional)")}
          {optional("education", "Education (optional)")}
          <Field label="Years of experience needed" error={errors.min_years}>
            {(control) => (
              <input {...control} type="number" min={0} max={50} onBlur={() => blur("min_years")}
                value={Number.isNaN(draft.values.min_years) ? "" : draft.values.min_years}
                onChange={(e) => set({ min_years: e.target.valueAsNumber })} />
            )}
          </Field>
        </div>
      </Card>
      <Card title="Skills" description="Resumes are screened against these.">
        {skills("must", "Must-have skills", "must_have")}
        {skills("good", "Good-to-have skills", "good_to_have")}
      </Card>
      <RulesFields rules={draft.values.rules} error={errors.not_matched_below} onBlur={() => blur("not_matched_below")}
        onChange={(rules) => set({ rules })} />
      <Card title="Call script" description="What the assistant knows and says. The opening line is fixed.">
        <Field label="Call language">
          {(control) => (
            <select {...control} value={draft.values.language} onChange={(e) => set({ language: e.target.value as Language })}>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          )}
        </Field>
        {long("call_context", "About the job, for the call", 1500, undefined, "Spoken as typed, so type it in Hindi.")}
        {long("assistant_instructions", "Instructions for the assistant", 1500,
          "How to speak and what to stress or leave out. For example: be brief, and do not promise a salary.",
          "Write them in Hindi.")}
        {long("faq", "Answers to common questions", 3000,
          "Salary, shift and location, so the assistant can answer when asked.", "Type them in Hindi.")}
        <Button className="justify-self-start" pending={script.pending}
          onClick={() => void script.run(async () => setPreview((await api.scriptPreview(input)).lines))}>
          Preview what will be said
        </Button>
        {script.error && <p role="alert" className="text-stop-fg">{script.error.message}</p>}
        {preview && <p className="muted">The name shown is a sample. Each call uses the candidate&apos;s own name.</p>}
        {preview && (
          <ol className="grid gap-2 rounded-lg bg-surface-2 p-4" lang={draft.values.language} aria-label="What will be said">
            {preview.map((line, index) => <li key={index} className="reading">{line}</li>)}
          </ol>
        )}
      </Card>
      <QuestionsFields questions={draft.values.questions} language={draft.values.language} errors={errors}
        onBlur={() => blur(...draft.values.questions.flatMap((q, i) => (q.text ? [`questions.${i}.text`, `questions.${i}.accept`] : [])))}
        onChange={(questions) => set({ questions })} />
      {failed && <p role="alert" className="font-semibold text-stop-fg">{failed}</p>}
      <div className="panel flex justify-end gap-2 px-4 py-3">
        <Button onClick={() => (dirty ? setLeaving(back) : leave(back))}>Cancel</Button>
        <Button type="submit" variant="primary" writes pending={pending}>Save opening</Button>
      </div>
      {leaving && (
        <ConfirmDialog title="Discard changes?" confirm="Discard changes" danger onClose={() => setLeaving(undefined)}
          onConfirm={() => leave(leaving)} />
      )}
      {moves && (
        <ConfirmDialog title="Save and move candidates?" confirm="Save" pending={pending} onClose={() => setMoves(undefined)} onConfirm={() => void store()}>
          <p>
            {moves.moving} will move. After saving: {moves.matched} Matched, {moves.check} Check, {moves.not_matched} Not matched.
            {moves.leaving_queue > 0 && ` ${moves.leaving_queue} will leave the call queue.`}
          </p>
          <p className="muted">People already called, and those you decided yourself, stay where they are.</p>
        </ConfirmDialog>
      )}
    </form>
  );
}
