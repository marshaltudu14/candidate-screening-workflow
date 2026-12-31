/** Invented people and sample numbers only. Nothing here belongs to a real person. */
import type {
  Answer, Call, CallOutcome, HistoryEntry, Language, Opening, Question, Reason, Settings, State, UploadFile, User,
} from "@/lib/api/types";
import { DEFAULT_RULES, DEFAULT_SETTINGS } from "@/lib/openingForm";
import type { Person as Profile } from "./rules";

/** What a sample person does when called; the last two digits follow the simulator's numbering. */
export type Script =
  | "pass" | "miss" | "no_answer" | "busy_once" | "later" | "wrong" | "not_interested" | "dnc" | "person"
  | "failed" | "no_result";

/** `phone` is the number that was rung, which a later correction does not change. */
type DemoCall = Call & { due?: number; phone?: string | null };
export type DemoOpening = Omit<Opening, "counts" | "pending_files" | "unconfirmed_count">;
export type DemoCandidate = Profile & {
  id: string; opening_id: string; name: string | null; phone: string | null; email: string | null;
  state: State; reason: Reason | null; decided_by: "system" | "recruiter"; attempts: number;
  next_call_at: number | null; since: number; version: number; confirmed: boolean; filename: string;
  answers: Answer[]; calls: DemoCall[]; history: HistoryEntry[]; script: Script;
  /** The resume could not be read, so there is nothing to show reasons from. */
  unread?: boolean;
  /** Who put them on Do not call, when that is known. */
  opted_out_by?: "candidate" | "recruiter";
};
export type BatchItem = {
  fileId: string; filename: string; person: DemoCandidate | null; kind: "added" | "duplicate" | "unreadable";
};
type DemoUpload = {
  id: string; opening_id: string; contact_confirmed: boolean; created_at: string;
  files: UploadFile[]; pending: BatchItem[];
};
export type DemoState = {
  version: 1; clock: number; paused: boolean; seq: number; settings: Settings;
  openings: DemoOpening[]; candidates: DemoCandidate[]; uploads: DemoUpload[]; dnc: string[];
  events: { opening_id: string; candidate_id: string | null; at: string; actor: string; text: string }[];
  users: User[];
};

/** Thursday 31 December 2026, 10:30 in India. */
const START = Date.parse("2026-12-31T05:00:00Z");
export const DEMO_USER = { id: "demo-user", email: "asha@example.com", name: "Asha" };
export const samplePhone = (n: number) => `+91 00000 000${String(n).padStart(2, "0")}`;

const yes = (id: string, text: string): Question => ({ id, text, kind: "yes_no", accept: { equals: true } });
const num = (id: string, text: string, max?: number): Question => ({
  id, text, kind: "number", accept: max === undefined ? null : { max },
});
const skill = (term: string, ...aliases: string[]) => ({ term, aliases });

const opening = (
  id: string, title: string, company_name: string, language: Language, rest: Partial<DemoOpening>,
): DemoOpening => ({
  id, title, company_name, language, must_have: [], good_to_have: [], min_years: 0, location: null, education: null,
  call_context: "", assistant_instructions: "", faq: "", questions: [], rules: DEFAULT_RULES, status: "open", calling_on: true, version: 1,
  created_at: new Date(START - 6 * 86400000).toISOString(), ...rest,
});

const OPENINGS: DemoOpening[] = [
  opening("o-dev", "Java developer", "Northwind Softworks", "en", {
    must_have: [skill("Java"), skill("Spring Boot", "Spring")], good_to_have: [skill("AWS"), skill("Docker")],
    min_years: 3, location: "Bengaluru", call_context: "Backend work on an order system. Hybrid, three days in the office.",
    assistant_instructions: "Be brief and polite. Do not promise a salary figure.",
    faq: "Salary: discussed after the first interview.\nShift: day shift, Monday to Friday.\nLocation: Bengaluru office, three days a week.",
    questions: [num("notice", "What is your notice period in days?", 60), num("pay", "What yearly pay do you expect, in lakh?")],
  }),
  opening("o-voice", "Voice process executive", "Clearline Support", "hi", {
    must_have: [skill("Customer service", "Customer support"), skill("Hindi")], good_to_have: [skill("BPO")],
    location: "Indore", call_context: "Inbound customer calls for a home appliance brand. Training is paid.",
    questions: [yes("shifts", "क्या आप बदलती शिफ्ट में काम कर सकते हैं?"), num("notice", "आपका नोटिस पीरियड कितने दिन का है?", 30)],
  }),
  opening("o-nurse", "Staff nurse", "Greenleaf Clinics", "en", {
    must_have: [skill("Nursing registration", "Registered nurse"), skill("Patient care")], good_to_have: [skill("ICU")],
    min_years: 1, location: "Kochi", education: "Nursing", calling_on: false,
    call_context: "Ward nursing at a small clinic.", questions: [yes("nights", "Can you work night shifts?")],
  }),
];

const PLACE: Record<string, string> = { "o-dev": "Bengaluru", "o-voice": "Indore", "o-nurse": "Kochi" };

export function scriptedAnswers(open: DemoOpening, pass: boolean): Answer[] {
  return open.questions.map((q, index) => {
    const wrong = !pass && index === 0 && q.accept !== null;
    let value: boolean | number | string = "Noted";
    if (q.kind === "yes_no") value = !wrong;
    if (q.kind === "number") {
      const max = q.accept && "max" in q.accept ? q.accept.max : undefined;
      value = max === undefined ? 12 : wrong ? max + 30 : Math.max(0, max - 15);
    }
    return { question_id: q.id, question: q.text, kind: q.kind, value, original_value: null, accepted: !wrong };
  });
}

// The server's fixed opening lines, word for word; recruiters cannot edit them.
const FIXED: Record<Language, [string, string, string]> = {
  en: [
    "Hello, this is an AI assistant calling on behalf of {company}.",
    "Am I speaking with {name}?",
    "Is now a good time to talk about the {title} role?",
  ],
  hi: [
    "नमस्ते, मैं एक AI सहायक हूँ और {company} की ओर से कॉल कर रही हूँ।",
    "क्या मेरी बात {name} से हो रही है?",
    "क्या {title} पद के बारे में बात करने के लिए अभी सही समय है?",
  ],
};

export function fixedLines(
  open: { language: Language; company_name: string; title: string }, name: string,
): string[] {
  return FIXED[open.language].map((line) =>
    line.replace("{company}", open.company_name).replace("{title}", open.title).replace("{name}", name));
}

// What the candidate says comes back in English, whatever the call's language.
const ENDINGS: Record<CallOutcome, [said: string, summary: string]> = {
  completed: ["Thank you.", "Answered the questions."],
  call_later: ["I am busy now. Please call later.", "Asked for a call later."],
  wrong_number: ["No, you have the wrong number.", "Wrong number."],
  not_interested: ["I am not interested in this job.", "Not interested in this opening."],
  do_not_call: ["Please do not call me again.", "Asked not to be called again."],
  wants_person: ["I would like to speak to a person.", "Wants to speak to a person."],
  incomplete: ["Sorry, I have to go.", "The call ended early."],
};

export function talk(open: DemoOpening, name: string, outcome: CallOutcome, answers: Answer[]) {
  const [closing, summary] = ENDINGS[outcome];
  const [hello, confirm, goodTime] = fixedLines(open, name);
  const say = (role: "agent" | "user", en_text: string) => ({ role, en_text });
  const transcript = [say("agent", `${hello} ${confirm}`)];
  if (outcome !== "wrong_number") {
    transcript.push(say("user", "Yes, speaking."), say("agent", goodTime));
    if (outcome === "completed") {
      transcript.push(say("user", "Yes, go ahead."));
      for (const answer of answers) {
        const said = typeof answer.value === "boolean" ? (answer.value ? "Yes." : "No.") : String(answer.value);
        transcript.push(say("agent", answer.question), say("user", said));
      }
    }
  }
  transcript.push(say("user", closing));
  return { transcript, summary };
}

/** The history line a finished call leaves, as the server words it. */
export function callLine(state: State): string {
  const lines: Partial<Record<State, string>> = {
    shortlisted: "Call answered. Shortlisted.",
    check: "Call answered. An answer needs checking.",
    unreachable: "No answer after the last try.",
    not_interested: "Said they are not interested.",
    do_not_call: "Asked not to be called again.",
    queued: "Call did not finish. Queued to try again.",
  };
  return lines[state] ?? "Call ended. Needs your attention.";
}

type Seed = {
  name: string | null; opening: string; n: number; state: State; reason?: Reason; skills?: number; years?: number;
  script?: Script; hoursAgo?: number; calls?: [Call["status"], CallOutcome | null][];
};

const done: Seed["calls"] = [["connected", "completed"]];

/** n 98 and 99 stand for "no number". */
const SEEDS: Seed[] = [
  { opening: "o-dev", name: "Tara Iyer", n: 20, state: "shortlisted", calls: done },
  { opening: "o-dev", name: "Rohan Bose", n: 21, state: "check", reason: "doubtful_match", skills: 1, hoursAgo: 26 },
  { opening: "o-dev", name: "Meera Nair", n: 22, state: "needs_attention", reason: "wants_person", hoursAgo: 3, calls: [["connected", "wants_person"]] },
  { opening: "o-dev", name: "Kabir Sethi", n: 23, state: "queued" },
  { opening: "o-dev", name: "Ananya Ghosh", n: 3, state: "queued", script: "no_answer" },
  { opening: "o-dev", name: "Vivek Rao", n: 24, state: "needs_attention", reason: "no_result", hoursAgo: 2, calls: [["no_result", null]] },
  { opening: "o-dev", name: "Sana Qureshi", n: 25, state: "not_matched", skills: 0 },
  { opening: "o-dev", name: "Dev Malhotra", n: 26, state: "unreachable", calls: [["no_answer", null], ["busy", null], ["no_answer", null]] },
  { opening: "o-dev", name: "Ishita Paul", n: 27, state: "needs_attention", reason: "incomplete_call", hoursAgo: 1, calls: [["connected", "incomplete"]] },
  { opening: "o-voice", name: "Pooja Verma", n: 30, state: "shortlisted", calls: done },
  { opening: "o-voice", name: "Arjun Yadav", n: 31, state: "check", reason: "answers_miss", hoursAgo: 4, calls: done },
  { opening: "o-voice", name: "Neha Jain", n: 32, state: "calling" },
  { opening: "o-voice", name: "Imran Ali", n: 8, state: "calling", script: "dnc" },
  { opening: "o-voice", name: "Kavya Sharma", n: 9, state: "queued", script: "person" },
  { opening: "o-voice", name: "Rahul Tiwari", n: 4, state: "queued", script: "busy_once" },
  { opening: "o-voice", name: "Sunita Dubey", n: 2, state: "queued", script: "miss" },
  { opening: "o-voice", name: "Manoj Patel", n: 33, state: "needs_attention", reason: "wrong_number", hoursAgo: 20, calls: [["connected", "wrong_number"]] },
  { opening: "o-voice", name: "Farah Khan", n: 34, state: "needs_attention", reason: "call_failed", hoursAgo: 5, calls: [["failed", null]] },
  { opening: "o-voice", name: "Deepak Joshi", n: 35, state: "needs_attention", reason: "callback_limit", hoursAgo: 6, calls: [["connected", "call_later"], ["connected", "call_later"], ["connected", "call_later"]] },
  { opening: "o-voice", name: "Ritu Chouhan", n: 36, state: "not_interested", calls: [["connected", "not_interested"]] },
  { opening: "o-voice", name: "Sameer Gupta", n: 37, state: "do_not_call", calls: [["connected", "do_not_call"]] },
  { opening: "o-nurse", name: "Anjali Menon", n: 40, state: "matched", reason: "calling_off", years: 4 },
  { opening: "o-nurse", name: "Joseph Mathew", n: 41, state: "check", reason: "doubtful_match", skills: 1, years: 6, hoursAgo: 8 },
  { opening: "o-nurse", name: "Lakshmi Pillai", n: 99, state: "needs_attention", reason: "no_phone", hoursAgo: 30 },
  { opening: "o-nurse", name: null, n: 98, state: "needs_attention", reason: "could_not_read", skills: 0, hoursAgo: 28 },
  { opening: "o-nurse", name: "Nikhil Kurian", n: 42, state: "not_matched", skills: 0, years: 0 },
];

/** Level 2 holds every must-have, 1 holds one and part of another, 0 holds none. */
export function person(
  open: DemoOpening, id: string, name: string | null, phone: string | null, level: number, at: number, years?: number,
): DemoCandidate {
  const must = open.must_have.map((s) => s.term);
  return {
    skills: level >= 2 ? [...must, ...open.good_to_have.slice(0, 1).map((s) => s.term)] : level === 1 ? must.slice(0, 1) : [],
    partial: level === 1 ? must.slice(1, 2) : [],
    years: years ?? open.min_years + 2,
    location: PLACE[open.id] ?? open.location,
    education: open.education ? "Diploma in Nursing" : "Graduate",
    id, opening_id: open.id, name, phone,
    email: name ? `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com` : null,
    state: "matched", reason: null, decided_by: "system", attempts: 0, next_call_at: null, since: at, version: 1,
    confirmed: true, filename: name ? `${name.replace(/ /g, "_")}_resume.pdf` : "scan_0041.pdf",
    answers: [], calls: [], history: [], script: "pass",
  };
}

const call = (id: string, at: string, status: Call["status"]): DemoCall => ({
  id, started_at: at, ended_at: at, status, outcome: null, duration_seconds: null, failure_reason: null,
  summary: null, transcript: [], simulated: true,
});

function seedCandidate(seed: Seed, index: number): DemoCandidate {
  const open = OPENINGS.find((o) => o.id === seed.opening)!;
  const at = START - (seed.hoursAgo ?? 1 + (index % 5)) * 3600000;
  const phone = seed.n >= 98 ? null : samplePhone(seed.n);
  const who = person(open, `c-${index + 1}`, seed.name, phone, seed.skills ?? 2, at, seed.years);
  who.state = seed.state;
  who.reason = seed.reason ?? null;
  who.script = seed.script ?? "pass";
  who.calls = (seed.calls ?? []).map(([status, outcome], i) => {
    const started = new Date(at - (seed.calls!.length - 1 - i) * 3 * 3600000).toISOString();
    const made = call(`${who.id}-call-${i + 1}`, started, status);
    if (status === "failed") made.failure_reason = "This number is registered as do not disturb.";
    if (!outcome) return made;
    const answers = outcome === "completed" ? scriptedAnswers(open, seed.reason !== "answers_miss") : [];
    if (outcome === "completed") who.answers = answers;
    return { ...made, outcome, duration_seconds: 74, ...talk(open, seed.name ?? "", outcome, answers) };
  });
  who.calls.forEach((made) => { made.phone = phone; });
  who.attempts = who.calls.length;
  if (seed.state === "calling") {
    who.attempts = 1;
    who.calls = [{
      ...call(`${who.id}-call-1`, new Date(START - 120000).toISOString(), "in_progress"),
      ended_at: null, due: START + (4 + index) * 60000,
    }];
    // A live call has been waiting only since it was dialled.
    who.since = START - 120000;
  }
  if (seed.state === "queued") who.next_call_at = START;
  if (seed.state === "do_not_call") who.opted_out_by = "candidate";
  who.history = seedHistory(who, at);
  if (seed.reason === "could_not_read") who.unread = true;
  return who;
}

/** Added, then a start and a result for each call made. */
function seedHistory(who: DemoCandidate, since: number): HistoryEntry[] {
  const first = who.calls[0] ? Date.parse(who.calls[0].started_at) : since;
  const entry = (at: string, text: string): HistoryEntry => ({ at, actor: "System", text });
  const added = who.unread || who.reason === "could_not_read" ? "The resume could not be read." : "Added from a resume.";
  return [
    entry(new Date(Math.min(since, first) - 600000).toISOString(), added),
    ...who.calls.flatMap((made, index) => {
      const started = entry(made.started_at, "Call started.");
      if (made.status === "in_progress") return [started];
      const last = index === who.calls.length - 1;
      const line = made.status === "no_result" ? "No result came back from the call."
        : callLine(last ? who.state : "queued");
      return [started, entry(made.ended_at!, line)];
    }),
  ];
}

export function initialState(): DemoState {
  const candidates = SEEDS.map(seedCandidate);
  return {
    version: 1, clock: START, paused: false, seq: 1, settings: { ...DEFAULT_SETTINGS },
    openings: structuredClone(OPENINGS), candidates, uploads: [],
    dnc: [samplePhone(37)],
    events: candidates.flatMap((c) => c.history.map((entry) => ({ opening_id: c.opening_id, candidate_id: c.id, ...entry })))
      .sort((a, b) => a.at.localeCompare(b.at)),
    users: [DEMO_USER, { id: "demo-user-2", email: "ravi@example.com", name: "Ravi" }],
  };
}
