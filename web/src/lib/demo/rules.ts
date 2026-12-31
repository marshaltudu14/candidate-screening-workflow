/** The demo's copy of the published grouping and calling rules, applied to invented data. */
import type { Criterion, Group, OpeningInput, Settings } from "@/lib/api/types";
import { yearsText } from "@/lib/status";

export type Person = {
  skills: string[]; partial: string[]; years: number | null; location: string | null; education: string | null;
};

const worth = { met: 1, partial: 0.5, missing: 0 } as const;

/** The sample resumes' own sentences, by the skill they show. */
const RESUME_LINES: Record<string, string> = {
  java: "Built order and billing services in Java for a retail client.",
  "spring boot": "Developed REST APIs with Spring Boot, used by two mobile apps.",
  aws: "Moved the reporting jobs to AWS and kept them running.",
  docker: "Packaged the team's services with Docker for release.",
  "customer service": "Handled around 60 customer calls a day at an appliance helpline.",
  hindi: "Languages: Hindi and English, spoken and written.",
  bpo: "Two shifts a week on an inbound BPO process for a telecom client.",
  "nursing registration": "Registered nurse with the state nursing council.",
  "patient care": "Looked after up to 12 patients a shift on a general ward.",
  icu: "Worked night shifts in a six-bed ICU.",
};

export function judge(opening: OpeningInput, person: Person): { group: Group; score: number; criteria: Criterion[] } {
  const has = (list: string[], names: string[]) =>
    names.find((name) => list.some((item) => item.toLowerCase() === name.toLowerCase()));
  const skill = (kind: "must" | "good") => (wanted: { term: string; aliases: string[] }): Criterion => {
    const names = [wanted.term, ...wanted.aliases];
    const met = has(person.skills, names);
    const partial = has(person.partial, names);
    return {
      kind, term: wanted.term, result: met ? "met" : partial ? "partial" : "missing",
      evidence: met ? RESUME_LINES[met.toLowerCase()] ?? `Used ${met} in the last role.`
        : partial ? `Completed a short course in ${partial}.` : null,
    };
  };
  const criteria: Criterion[] = [...opening.must_have.map(skill("must")), ...opening.good_to_have.map(skill("good"))];
  const years = person.years;
  if (opening.min_years > 0) {
    criteria.push({
      kind: "experience", term: yearsText(opening.min_years),
      result: years !== null && years >= opening.min_years ? "met"
        : years === null || years >= opening.min_years - 1 ? "partial" : "missing",
      evidence: years === null ? null : `About ${yearsText(years)}`,
    });
  }
  const place = (kind: "location" | "education", wanted: string | null, found: string | null) => {
    if (!wanted) return;
    const met = !!found && found.toLowerCase().includes(wanted.toLowerCase());
    criteria.push({ kind, term: wanted, result: met ? "met" : "partial", evidence: found });
  };
  place("location", opening.location, person.location);
  place("education", opening.education, person.education);

  const coverage = (kind: "must" | "good") => {
    const list = criteria.filter((c) => c.kind === kind);
    return list.length === 0 ? 1 : list.reduce((sum, c) => sum + worth[c.result], 0) / list.length;
  };
  const must = coverage("must");
  const { rules } = opening;
  const required = criteria.filter(
    (c) => (c.kind === "experience" || c.kind === "location" || c.kind === "education") && rules[`${c.kind}_mode`] === "required",
  );
  let group: Group = "check";
  if (must * 100 < rules.not_matched_below || required.some((c) => c.kind === "experience" && c.result === "missing")) {
    group = "not_matched";
  } else if (criteria.every((c) => c.kind !== "must" || c.result === "met") && required.every((c) => c.result === "met")) {
    group = "matched";
  }
  return { group, score: Math.round(80 * must + 20 * coverage("good")), criteria };
}

const IST = 330 * 60000;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The first moment at or after `at` when calls are allowed, in India time. */
export function nextOpen(at: number, settings: Settings): number {
  const start = minutesOf(settings.window_start);
  const end = minutesOf(settings.window_end);
  let local = at + IST;
  for (let day = 0; day < 8; day += 1) {
    const date = new Date(local);
    const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const minute = (local - midnight) / 60000;
    if (settings.days.includes(weekday) && minute < end) {
      return minute >= start ? local - IST : midnight + start * 60000 - IST;
    }
    local = midnight + 86400000;
  }
  return at;
}
