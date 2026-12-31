/** The DataSource of the public demo: everything stays in this browser. */
import { ApiError, type DataSource, type DemoControls } from "@/lib/api/client";
import type * as T from "@/lib/api/types";
import { toCsv } from "@/lib/csv";
import { validateOpening, validatePassword, validateSettings, validateUser } from "@/lib/openingForm";
import { when } from "@/lib/time";
import { sampleBatch } from "./batch";
import { DEMO_USER, fixedLines, initialState,type DemoCandidate, type DemoOpening, type DemoState } from "./fixtures";
import {
  advanceTo, block, log, move, nextEvent, openingOf, readOne, reconcile, rescorable, settleDue, sort, tick, unusable,
} from "./replay";
import { judge, nextOpen } from "./rules";

export const STORAGE_KEY = "screening-demo:v3";
const STALE = "Someone else changed this. Reload to see it.";
const STATES: T.State[] = [
  "check", "not_matched", "matched", "queued", "calling", "shortlisted", "unreachable", "not_interested",
  "do_not_call", "needs_attention",
];
const MOVED = { matched: "Matched", check: "Check", not_matched: "Not matched", shortlisted: "Shortlisted" };

/** States in which a recruiter resolves someone by hand, call or no call. */
const BY_HAND: T.State[] = ["check", "needs_attention", "shortlisted", "unreachable"];

/** What the candidate answered, or the blank sheet a recruiter may fill in when no call connected. */
function answerSheet(who: DemoCandidate, open: DemoOpening): T.Answer[] {
  if (who.answers.length) return who.answers;
  if (who.state === "calling" || who.state === "do_not_call") return [];
  if (!who.calls.length && !BY_HAND.includes(who.state)) return [];
  return open.questions.map((q) => ({
    question_id: q.id, question: q.text, kind: q.kind, value: null, original_value: null, accepted: null,
  }));
}

/** As the server lists them. */
function allowedActions(who: DemoCandidate, open: DemoOpening, listed: boolean, redial: boolean): T.Action[] {
  if (who.state === "calling") return who.phone && !listed ? ["do_not_call"] : [];
  if (who.state === "do_not_call") return listed ? ["lift_do_not_call", "delete"] : ["delete"];
  const actions: T.Action[] = ["move", "edit_contact"];
  if (who.phone && !listed && redial && [...BY_HAND, "not_interested"].includes(who.state)) actions.push("call_again");
  if (!who.confirmed) actions.push("confirm_contact");
  if (answerSheet(who, open).length) actions.push("edit_answers");
  if (who.phone) actions.push(listed ? "lift_do_not_call" : "do_not_call");
  actions.push("delete");
  return actions;
}

const unconfirmed = (who: DemoCandidate) => who.state === "matched" && !who.confirmed;

function count(candidates: DemoCandidate[]) {
  const counts = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<T.State, number>;
  for (const who of candidates) counts[who.state] += 1;
  return counts;
}

function paged<R>(items: R[], { page = 1, page_size = 25 }: T.Paging): T.Page<R> {
  return { items: items.slice((page - 1) * page_size, page * page_size), total: items.length, page, page_size };
}

export function createDemoSource(storage?: Pick<Storage, "getItem" | "setItem">): DataSource {
  let state: DemoState = initialState();
  let notice: string | null = null;
  let playing = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let loaded = false;
  const listeners = new Set<() => void>();
  const store = () => storage ?? (typeof localStorage === "undefined" ? null : localStorage);

  function load() {
    if (loaded) return;
    loaded = true;
    try {
      const saved = store()?.getItem(STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as DemoState;
      if (parsed.version !== 1 || !Array.isArray(parsed.candidates) || !parsed.settings) throw new Error("shape");
      state = parsed;
    } catch {
      notice = "Saved changes were damaged, so the demo was reset.";
    }
    run();
  }
  function save() {
    try {
      store()?.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      notice = "Changes will be lost on reload.";
    }
    listeners.forEach((listener) => listener());
  }
  /** Files are read even while paused; calls only move while playing. */
  function run() {
    const needed = playing || state.uploads.some((u) => u.pending.length > 0);
    if (needed && !timer) {
      timer = setInterval(() => {
        readOne(state);
        if (playing) tick(state);
        save();
        run();
      }, 1000);
    } else if (!needed && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  const iso = () => new Date(state.clock).toISOString();
  const findOpening = (id: string) => {
    const found = state.openings.find((o) => o.id === id);
    if (!found) throw new ApiError("not_found", "Not found.");
    return found;
  };
  /** With a version, the caller is writing: a live call or an older version refuses it. */
  const find = (id: string, version?: number) => {
    const who = state.candidates.find((c) => c.id === id);
    if (!who) throw new ApiError("not_found", "Not found.");
    if (version !== undefined) {
      if (who.state === "calling") throw new ApiError("call_in_progress", "Call in progress. You can act when it ends.");
      if (who.version !== version) throw new ApiError("stale_version", STALE);
    }
    return who;
  };
  const current = (open: DemoOpening, version: number) => {
    if (open.version !== version) throw new ApiError("stale_version", STALE);
    open.version += 1;
  };
  const invalid = (fields: Record<string, string>) => {
    if (Object.keys(fields).length) throw new ApiError("invalid", "Check the marked fields.", fields);
  };

  const summary = (who: DemoCandidate): T.CandidateSummary => {
    const open = openingOf(state, who.opening_id);
    const verdict = who.unread ? null : judge(open, who);
    return {
      id: who.id, opening_id: who.opening_id, opening_title: open.title, name: who.name, phone: who.phone,
      state: who.state, reason: who.reason, group: verdict?.group ?? null, score: verdict?.score ?? null,
      decided_by: who.decided_by, attempts: who.attempts,
      next_call_at: who.next_call_at === null ? null : new Date(who.next_call_at).toISOString(),
      waiting_since: new Date(who.since).toISOString(), version: who.version, has_call: who.calls.length > 0,
      waiting_reason: waitingReason(who),
      opted_out_by: who.state === "do_not_call" ? who.opted_out_by ?? null : null,
      last_call_status: who.calls.at(-1)?.status ?? null,
    };
  };
  /** Why a queued person is not being called yet, checked in the dialler's order. Null is next in line. */
  const waitingReason = (who: DemoCandidate) => {
    if (who.reason === "number_unusable") return "This number cannot be called again. Change the number first.";
    if (who.state !== "queued") return null;
    const due = Math.max(state.clock, who.next_call_at ?? 0);
    const at = (time: number) => when(new Date(time).toISOString(), 0);
    if (state.paused) return "Calling is paused.";
    if (!openingOf(state, who.opening_id).calling_on) return "Calling is off for this opening.";
    if (nextOpen(state.clock, state.settings) > state.clock) {
      return `Outside calling hours. Next calls ${at(nextOpen(due, state.settings))}.`;
    }
    if (due > state.clock) return `Next try ${at(due)}.`;
    const live = state.candidates.filter((c) => c.state === "calling").length;
    return live >= state.settings.max_parallel ? "Waiting for a free line." : null;
  };
  const detail = (who: DemoCandidate): T.Candidate => {
    const open = openingOf(state, who.opening_id);
    return structuredClone({
      ...summary(who), email: who.email, experience_years: who.unread ? null : who.years,
      has_resume: true, resume_filename: who.filename,
      criteria: who.unread ? [] : judge(open, who).criteria,
      answers: answerSheet(who, open), calls: who.calls.map((c) => ({ ...c, due: undefined })), history: who.history,
      allowed_actions: allowedActions(who, open, listed(who), canRedial(who)),
    });
  };
  const listed = (who: DemoCandidate) => !!who.phone && state.dnc.includes(who.phone);
  const canRedial = (who: DemoCandidate) => !who.phone || !unusable(state, who.phone);
  const view = (open: DemoOpening): T.Opening => structuredClone({
    ...open,
    counts: count(state.candidates.filter((c) => c.opening_id === open.id)),
    unconfirmed_count: state.candidates.filter((c) => c.opening_id === open.id && unconfirmed(c)).length,
    pending_files: state.uploads.filter((u) => u.opening_id === open.id).reduce((n, u) => n + u.pending.length, 0),
  });
  const upload = (u: DemoState["uploads"][number]): T.Upload =>
    structuredClone({ id: u.id, contact_confirmed: u.contact_confirmed, created_at: u.created_at, files: u.files });

  /** Every write: apply, persist, tell the screens. */
  async function write<R>(change: () => R): Promise<R> {
    load();
    const result = change();
    save();
    run();
    return result;
  }
  async function read<R>(get: () => R): Promise<R> {
    load();
    return get();
  }
  const noUpload = () => Promise.reject(new ApiError("not_allowed", "The demo does not take files."));
  const ofOpening = (id: string) => state.candidates.filter((c) => c.opening_id === id);

  /** An id that was asked on a call and then removed, or now has another kind, is replaced. */
  function keepUnique(open: DemoOpening, questions: T.Question[]): T.Question[] {
    const asked = new Set(ofOpening(open.id).filter((c) => c.calls.length).flatMap((c) => c.answers.map((a) => a.question_id)));
    const kinds = new Map(open.questions.map((q) => [q.id, q.kind]));
    const taken = new Set([...asked, ...questions.map((q) => q.id)]);
    let n = 1;
    return questions.map((question) => {
      if (!asked.has(question.id) || kinds.get(question.id) === question.kind) return question;
      while (taken.has(`q${n}`)) n += 1;
      taken.add(`q${n}`);
      return { ...question, id: `q${n}` };
    });
  }

  function preview(id: string, input: T.OpeningInput): T.PreviewCounts {
    const now = findOpening(id);
    const next: DemoOpening = { ...now, ...input };
    const result = { matched: 0, check: 0, not_matched: 0, moving: 0, leaving_queue: 0 };
    for (const who of ofOpening(id).filter((c) => !c.unread)) {
      const before = judge(now, who).group;
      const after = rescorable(who) ? judge(next, who).group : before;
      result[after] += 1;
      if (after !== before) result.moving += 1;
      if (who.state === "queued" && after !== "matched" && after !== before) result.leaving_queue += 1;
    }
    return result;
  }

  const demo: DemoControls = {
    playing: () => playing,
    play: () => { load(); playing = true; settleDue(state); save(); run(); },
    pause: () => { playing = false; save(); run(); },
    next: () => {
      load();
      while (readOne(state)) { /* finish reading first */ }
      const at = nextEvent(state);
      if (at !== null) advanceTo(state, Math.max(at, state.clock + 60000));
      save();
      run();
    },
    reset: () => { playing = false; notice = null; loaded = true; state = initialState(); save(); run(); },
    addSampleBatch: (openingId, contactConfirmed) => write(() => {
      const open = findOpening(openingId);
      if (open.status === "closed") throw new ApiError("opening_closed", "This opening is closed.");
      const id = `u-${state.seq++}`;
      const pending = sampleBatch(state, open, id);
      const added = {
        id, opening_id: openingId, contact_confirmed: contactConfirmed, created_at: iso(), pending,
        files: pending.map((item) => ({
          id: item.fileId, filename: item.filename, status: "waiting" as const, message: null, candidate_id: null,
        })),
      };
      state.uploads.push(added);
      return upload(added);
    }),
    notice: () => notice,
    subscribe: (listener) => { listeners.add(listener); return () => void listeners.delete(listener); },
  };

  return {
    capabilities: { demo: true, canUpload: false, needsSignIn: false },
    demo,
    login: async () => DEMO_USER,
    logout: async () => {},
    me: async () => DEMO_USER,
    listOpenings: (q = {}) => read(() => paged(state.openings.filter((o) => !q.status || o.status === q.status).map(view), q)),
    createOpening: (input) => write(() => {
      invalid(validateOpening(input));
      const open: DemoOpening = {
        ...structuredClone(input), id: `o-new-${state.seq++}`, status: "open", calling_on: false, version: 1, created_at: iso(),
      };
      state.openings.push(open);
      return view(open);
    }),
    getOpening: (id) => read(() => view(findOpening(id))),
    updateOpening: (id, { version, ...input }) => write(() => {
      const open = findOpening(id);
      invalid(validateOpening(input));
      current(open, version);
      const affected = ofOpening(id).filter((c) => rescorable(c) && !c.unread);
      const before = affected.map((c) => judge(open, c).group);
      const questions = keepUnique(open, structuredClone(input.questions));
      Object.assign(open, structuredClone(input), { questions });
      affected.forEach((who, index) => {
        if (judge(open, who).group !== before[index]) sort(state, who);
      });
      return view(open);
    }),
    previewOpening: (id, input) => read(() => preview(id, input)),
    scriptPreview: async (input) => ({
      lines: [
        ...fixedLines(input, input.language === "hi" ? "प्रिया शर्मा" : "Priya Sharma"),
        ...(input.call_context.trim() ? [input.call_context.trim()] : []),
        ...input.questions.map((q) => q.text).filter(Boolean),
      ],
    }),
    setCalling: (id, { on, version }) => write(() => {
      const open = findOpening(id);
      current(open, version);
      open.calling_on = on;
      ofOpening(id).forEach((c) => reconcile(state, c));
      return view(open);
    }),
    setStatus: (id, { status, version }) => write(() => {
      const open = findOpening(id);
      current(open, version);
      open.status = status;
      if (status === "closed") open.calling_on = false;
      ofOpening(id).forEach((c) => reconcile(state, c));
      return view(open);
    }),
    activity: (id, q = {}) => read(() => paged(
      state.events.filter((e) => e.opening_id === id).reverse()
        .map(({ at, actor, text, candidate_id }) => {
          const who = state.candidates.find((c) => c.id === candidate_id);
          return { at, actor, text, candidate_id, candidate_name: who?.name ?? null };
        }), q)),
    createUpload: noUpload,
    addFiles: noUpload,
    uploadFiles: noUpload,
    listUploads: (id, q = {}) => read(() => paged(state.uploads.filter((u) => u.opening_id === id).reverse().map(upload), q)),
    listCandidates: (q = {}) => read(() => {
      const needle = q.q?.trim().toLowerCase();
      const rows = state.candidates.filter((c) =>
        (!q.opening_id || c.opening_id === q.opening_id) &&
        (!q.state?.length || q.state.includes(c.state)) &&
        (!needle || [c.name, c.phone, c.email].some((v) => v?.toLowerCase().includes(needle)))).map(summary);
      if (q.sort === "score") rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
      else if (q.sort === "waiting") rows.sort((a, b) => a.waiting_since.localeCompare(b.waiting_since));
      else rows.sort((a, b) => b.waiting_since.localeCompare(a.waiting_since));
      return paged(rows, q);
    }),
    getCandidate: (id) => read(() => detail(find(id))),
    patchCandidate: (id, { version, ...changes }) => write(() => {
      const who = find(id, version);
      if (changes.phone !== undefined && changes.phone !== (who.phone ?? "")) {
        const digits = changes.phone.replace(/\D/g, "");
        if (!/^9100000000\d\d$/.test(digits)) invalid({ phone: "The demo takes sample numbers only, like +91 00000 00012." });
        who.phone = `+91 00000 000${digits.slice(-2)}`;
        who.attempts = 0;
      }
      if (changes.name !== undefined) who.name = changes.name.trim() || null;
      if (changes.email !== undefined) who.email = changes.email.trim() || null;
      who.version += 1;
      log(state, who, DEMO_USER.name, "Changed contact details.");
      // There is now a way to reach someone whose resume could not be read: a person looks.
      if (who.reason === "could_not_read" && who.phone) move(state, who, "check");
      else if (who.reason === "no_phone" && who.phone) sort(state, who);
      else reconcile(state, who);
      return detail(who);
    }),
    act: (id, body) => write(() => {
      // Do not call is the one change allowed while a call is live.
      const who = find(id, body.action === "do_not_call" ? undefined : body.version);
      if (who.version !== body.version) throw new ApiError("stale_version", STALE);
      if (!allowedActions(who, openingOf(state, who.opening_id), listed(who), canRedial(who)).includes(body.action)) {
        throw new ApiError("not_allowed", "That is not possible now.");
      }
      let text = "";
      if (body.action === "move") {
        const to = body.to!;
        who.decided_by = "recruiter";
        move(state, who, to);
        if (to === "matched") reconcile(state, who);
        text = `Moved to ${MOVED[to]}.${body.note ? ` Note: ${body.note}` : ""}`;
      } else if (body.action === "call_again") {
        who.decided_by = "recruiter";
        who.attempts = 0;
        move(state, who, "matched");
        reconcile(state, who);
        text = "Asked to call again.";
      } else if (body.action === "confirm_contact") {
        who.confirmed = true;
        who.version += 1;
        reconcile(state, who);
        text = "Confirmed that this person agreed to be contacted.";
      } else if (body.action === "do_not_call") {
        const phone = who.phone!;
        move(state, who, "do_not_call");
        block(state, phone, "recruiter");
        who.decided_by = "recruiter";
        text = "Added to Do not call.";
      } else if (body.action === "lift_do_not_call") {
        if ((body.reason?.trim().length ?? 0) < 5) invalid({ reason: "Write a reason of at least 5 characters." });
        state.dnc = state.dnc.filter((phone) => phone !== who.phone);
        state.candidates.filter((c) => c.phone === who.phone && c.state !== "calling")
          .forEach((c) => move(state, c, "check"));
        text = `Removed from Do not call. Reason: ${body.reason}`;
      }
      log(state, who, DEMO_USER.name, text);
      return detail(who);
    }),
    putAnswers: (id, { version, answers }) => write(() => {
      const who = find(id, version);
      const open = openingOf(state, who.opening_id);
      const sheet = answerSheet(who, open);
      if (!sheet.length || who.state === "do_not_call") throw new ApiError("not_allowed", "That is not possible now.");
      const heard = who.calls.some((c) => c.status === "connected");
      who.answers = sheet;
      for (const { question_id, value } of answers) {
        const answer = who.answers.find((a) => a.question_id === question_id);
        if (!answer || answer.value === value) continue;
        // Only what was heard on a call is remembered as the original.
        if (heard) answer.original_value ??= answer.value;
        answer.value = value;
        const accept = open.questions.find((q) => q.id === question_id)?.accept;
        if (accept && "equals" in accept) answer.accepted = value === accept.equals;
        else if (accept) {
          answer.accepted = typeof value === "number" && value >= (accept.min ?? -Infinity) && value <= (accept.max ?? Infinity);
        }
      }
      who.version += 1;
      log(state, who, DEMO_USER.name, "Corrected call answers.");
      return detail(who);
    }),
    deleteCandidate: (id, version) => write(() => {
      const who = find(id, version);
      state.candidates = state.candidates.filter((c) => c !== who);
      state.events = state.events.filter((e) => e.candidate_id !== id);
      state.uploads.forEach((u) => u.files.forEach((f) => {
        if (f.candidate_id === id) Object.assign(f, { candidate_id: null, filename: "", deleted: true });
      }));
      state.events.push({
        opening_id: who.opening_id, candidate_id: null, at: iso(), actor: DEMO_USER.name, text: "Deleted a candidate",
      });
    }),
    getResume: (id) => read(() => {
      const who = find(id);
      const text = `Sample resume (invented person)\n\n${who.name ?? "Unreadable scan"}\n${who.phone ?? ""}\n${who.skills.join(", ")}\n`;
      return { filename: who.filename.replace(/\.\w+$/, ".txt"), blob: new Blob([text], { type: "text/plain;charset=utf-8" }) };
    }),
    exportShortlist: (id) => read(() => {
      const open = findOpening(id);
      const listedIn = ofOpening(id).filter((c) => c.state === "shortlisted");
      // A column per question as it was worded when asked; before anyone was asked, today's questions.
      const asked = new Map(listedIn.flatMap((c) => c.answers.map((a) => [`${a.question_id} ${a.question}`, a.question])));
      const columns = asked.size ? [...asked] : open.questions.map((q) => [`${q.id} ${q.text}`, q.text] as [string, string]);
      const rows = listedIn.map((c) => [
        c.name, c.phone, c.email, c.years,
        ...columns.map(([column]) => {
          const value = c.answers.find((a) => `${a.question_id} ${a.question}` === column)?.value;
          return typeof value === "boolean" ? (value ? "Yes" : "No") : value;
        }),
        c.calls.at(-1)?.summary,
      ]);
      const head = ["Name", "Phone", "Email", "Years", ...columns.map(([, text]) => text), "Summary"];
      return { filename: "shortlist.csv", blob: new Blob([toCsv([head, ...rows])], { type: "text/csv;charset=utf-8" }) };
    }),
    overview: (openingId) => read(() => {
      const all = state.candidates.filter((c) => !openingId || c.opening_id === openingId);
      const needs = all.filter((c) => (c.state === "check" || c.state === "needs_attention")
        && openingOf(state, c.opening_id).status === "open").sort((a, b) => a.since - b.since);
      const pending = state.uploads.reduce((n, u) => n + u.pending.length, 0);
      const outcomes = new Map<T.OutcomeKey, number>();
      for (const call of all.flatMap((c) => c.calls)) {
        const key = call.status === "connected" ? call.outcome : call.status;
        if (!key || key === "in_progress" || key === "no_result" || key === "incomplete") continue;
        outcomes.set(key as T.OutcomeKey, (outcomes.get(key as T.OutcomeKey) ?? 0) + 1);
      }
      const read = all.filter((c) => c.reason !== "could_not_read");
      return {
        needs_me: needs.slice(0, 20).map(summary), needs_me_total: needs.length,
        live_calls: all.filter((c) => c.state === "calling").map(summary),
        funnel: {
          uploaded: all.length + pending,
          read: read.length,
          matched: read.filter((c) => c.state !== "check" && c.state !== "not_matched").length,
          called: all.filter((c) => c.calls.length > 0).length,
          shortlisted: all.filter((c) => c.state === "shortlisted").length,
        },
        call_outcomes: [...outcomes].map(([key, n]) => ({ key, count: n })),
        states: count(all), pending_files: pending, paused: state.paused,
        consent_waiting: state.openings.filter((o) => o.status === "open").map((o) => ({
          opening_id: o.id, title: o.title, waiting: all.filter((c) => c.opening_id === o.id && unconfirmed(c)).length,
        })).filter((o) => o.waiting > 0),
        calling_off: state.openings.filter((o) => !o.calling_on && o.status === "open").map((o) => ({
          opening_id: o.id, title: o.title, waiting: ofOpening(o.id).filter((c) => c.reason === "calling_off").length,
        })).filter((o) => o.waiting > 0),
        calls_simulated: true, now: iso(),
        calling_window_open: nextOpen(state.clock, state.settings) <= state.clock,
      };
    }),
    setPaused: (paused) => write(() => {
      state.paused = paused;
      return { paused };
    }),
    advance: (minutes) => write(() => {
      advanceTo(state, state.clock + minutes * 60000);
      return { now: iso() };
    }),
    getSettings: () => read(() => structuredClone(state.settings)),
    putSettings: (settings) => write(() => {
      invalid(validateSettings(settings));
      if (settings.version !== state.settings.version) throw new ApiError("stale_version", STALE);
      state.settings = { ...structuredClone(settings), version: settings.version + 1 };
      return structuredClone(state.settings);
    }),
    listUsers: () => read(() => structuredClone(state.users)),
    // Nobody signs in to the demo, so there is no password to keep.
    changePassword: (body) => write(() => invalid(validatePassword(body))),
    confirmContact: (id) => write(() => {
      findOpening(id);
      const waiting = ofOpening(id).filter(unconfirmed);
      for (const who of waiting) {
        who.confirmed = true;
        who.version += 1;
        log(state, who, DEMO_USER.name, "Confirmed that this person agreed to be contacted.");
        reconcile(state, who);
      }
      return { confirmed: waiting.length };
    }),
    createUser: (user) => write(() => {
      invalid(validateUser(user));
      const email = user.email.trim().toLowerCase();
      if (state.users.some((u) => u.email === email)) invalid({ email: "This email already has an account." });
      // The password is never kept: nobody signs in to the demo.
      const added = { id: `demo-user-new-${state.seq++}`, name: user.name.trim(), email };
      state.users.push(added);
      return structuredClone(added);
    }),
    deleteUser: (id) => write(() => {
      if (id === DEMO_USER.id) throw new ApiError("not_allowed", "You cannot remove your own account.");
      state.users = state.users.filter((u) => u.id !== id);
    }),
  };
}
