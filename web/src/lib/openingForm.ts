import type { NewUser, OpeningInput, Question, Rules, Settings, Skill } from "./api/types";

/** The server's message, unless the fields it names already show one. */
export function formError(
  error: { message: string; fields: Record<string, string> } | undefined, shown: (field: string) => boolean,
): string | undefined {
  if (!error) return undefined;
  return Object.keys(error.fields).some(shown) ? undefined : error.message;
}

export const DEFAULT_RULES: Rules = {
  experience_mode: "required", location_mode: "show", education_mode: "show", not_matched_below: 50,
};
export const DEFAULT_SETTINGS: Settings = {
  window_start: "10:00", window_end: "19:00", days: [1, 2, 3, 4, 5, 6],
  max_attempts: 3, retry_gap_minutes: 180, max_parallel: 4, retention_days: 180, version: 1,
};

export const EMPTY_OPENING: OpeningInput = {
  title: "", company_name: "", language: "en", must_have: [], good_to_have: [], min_years: 0,
  location: null, education: null, call_context: "", assistant_instructions: "", faq: "", questions: [],
  rules: DEFAULT_RULES,
};

/** The editable part of a saved opening. */
export const inputOf = (o: OpeningInput): OpeningInput => ({
  title: o.title, company_name: o.company_name, language: o.language, must_have: o.must_have,
  good_to_have: o.good_to_have, min_years: o.min_years, location: o.location, education: o.education,
  call_context: o.call_context, assistant_instructions: o.assistant_instructions, faq: o.faq,
  questions: o.questions, rules: o.rules,
});

export function validateUser({ name, email, password }: NewUser): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!name.trim()) errors.name = "Enter their name.";
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) errors.email = "Enter their email address.";
  if (password.length < 10) errors.password = "Use at least 10 characters.";
  return errors;
}

/** Whether saving would delete sooner than now. 0 keeps everything. */
/** Calls are never allowed outside these hours, India time. */
export const EARLIEST = "08:00";
export const LATEST = "21:00";

export function validatePassword(values: { current: string; new: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!values.current) errors.current = "Enter your current password.";
  if (values.new.length < 10 || values.new.length > 200) errors.new = "Use 10 to 200 characters.";
  return errors;
}

/**
 * Someone else saved settings while these were being edited: what this person changed stays, the rest takes
 * the newly saved value.
 */
export function mergeSettings(base: Settings, mine: Settings, theirs: Settings): Settings {
  const kept = Object.entries(mine).filter(
    ([key, value]) => key !== "version" && JSON.stringify(value) !== JSON.stringify(base[key as keyof Settings]));
  return { ...theirs, ...Object.fromEntries(kept) };
}

export const shortensRetention =(from: number, to: number) => to > 0 && (from === 0 || to < from);

export function validateSettings(settings: Settings): Record<string, string> {
  const errors: Record<string, string> = {};
  const whole = (key: "max_attempts" | "retry_gap_minutes" | "max_parallel", low: number, high: number) => {
    const value = settings[key];
    if (!Number.isInteger(value) || value < low || value > high) errors[key] = `Enter a number from ${low} to ${high}.`;
  };
  if (!/^\d\d:\d\d$/.test(settings.window_start)) errors.window_start = "Enter a start time.";
  if (!/^\d\d:\d\d$/.test(settings.window_end)) errors.window_end = "Enter an end time.";
  else if (settings.window_end <= settings.window_start) errors.window_end = "The end time must be after the start time.";
  if (!errors.window_start && settings.window_start < EARLIEST) errors.window_start = `Calls can start at ${EARLIEST} or later.`;
  if (!errors.window_end && settings.window_end > LATEST) errors.window_end = `Calls must end by ${LATEST}.`;
  if (settings.days.length === 0) errors.days = "Choose at least one day.";
  whole("max_attempts", 1, 5);
  whole("retry_gap_minutes", 15, 1440);
  whole("max_parallel", 1, 20);
  const days = settings.retention_days;
  if (!Number.isInteger(days) || days < 0 || days > 3650) errors.retention_days = "Enter a number from 0 to 3650.";
  return errors;
}

/** Skills are typed one per line, as "Skill, other name, other name". */
export const parseSkills = (text: string): Skill[] =>
  text.split("\n").map((line) => line.split(",").map((part) => part.trim()).filter(Boolean))
    .filter((parts) => parts.length > 0)
    .map(([term, ...aliases]) => ({ term, aliases }));

export const skillsText = (skills: Skill[]) =>
  skills.map((skill) => [skill.term, ...skill.aliases].join(", ")).join("\n");

export function newQuestionId(questions: Question[], retired: ReadonlySet<string> = new Set()): string {
  let n = questions.length + 1;
  // An id removed in this edit is not handed out again: its old answers would attach to the new question.
  while (retired.has(`q${n}`) || questions.some((question) => question.id === `q${n}`)) n += 1;
  return `q${n}`;
}

function skillError(skills: Skill[], required: boolean): string | null {
  if (required && skills.length === 0) return "Add at least one skill.";
  if (skills.length > 15) return "Use 15 skills or fewer.";
  if (skills.some((s) => s.term.length > 60 || s.aliases.some((a) => a.length > 60))) return "Keep each name within 60 characters.";
  if (skills.some((s) => s.aliases.length > 10)) return "Use 10 other names or fewer for a skill.";
  return null;
}

/** Field path to the message shown under it, in the order the fields appear. */
export function validateOpening(input: OpeningInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = (key: "title" | "company_name", label: string) => {
    const value = input[key].trim();
    if (!value) errors[key] = `Enter the ${label}.`;
    else if (value.length > 120) errors[key] = "Use 120 characters or fewer.";
  };
  name("title", "job title");
  name("company_name", "company name");
  const must = skillError(input.must_have, true);
  if (must) errors.must_have = must;
  const good = skillError(input.good_to_have, false);
  if (good) errors.good_to_have = good;
  if (!Number.isFinite(input.min_years) || input.min_years < 0 || input.min_years > 50) {
    errors.min_years = "Enter years between 0 and 50.";
  }
  const below = input.rules.not_matched_below;
  if (!Number.isFinite(below) || below < 0 || below > 100) errors.not_matched_below = "Enter a percentage from 0 to 100.";
  if (input.call_context.length > 1500) errors.call_context = "Use 1500 characters or fewer.";
  if (input.assistant_instructions.length > 1500) errors.assistant_instructions = "Use 1500 characters or fewer.";
  if (input.faq.length > 3000) errors.faq = "Use 3000 characters or fewer.";
  input.questions.forEach((question, index) => {
    if (!question.text.trim()) errors[`questions.${index}.text`] = "Enter the question.";
    else if (question.text.length > 300) errors[`questions.${index}.text`] = "Use 300 characters or fewer.";
    const accept = question.accept;
    if (accept && "min" in accept && accept.min !== undefined && accept.max !== undefined && accept.min > accept.max) {
      errors[`questions.${index}.accept`] = "The lowest number is above the highest.";
    }
  });
  return errors;
}
