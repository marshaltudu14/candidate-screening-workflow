import { readFileSync } from "node:fs";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { prepareDestination } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { actionButtons, queueCallText, willBeCalled } from "@/lib/actions";
import { createHttpSource } from "@/lib/api/http";
import type { Action, Reason, State } from "@/lib/api/types";
import { toCsv } from "@/lib/csv";
import { fixedLines, initialState } from "@/lib/demo/fixtures";
import { createDemoSource } from "@/lib/demo/source";
import { DEFAULT_SETTINGS, mergeSettings, newQuestionId, validatePassword, validateSettings } from "@/lib/openingForm";
import { safeNext } from "@/lib/safeNext";
import { explain, isWaiting, statusOf } from "@/lib/status";
import { read, write } from "@/lib/storage";

const source = () => {
  const data = new Map<string, string>();
  return createDemoSource({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
};
type Source = ReturnType<typeof createDemoSource>;
const find = async (from: Source, q: string) => from.getCandidate((await from.listCandidates({ q })).items[0].id);
const open = { status: "open" as const, calling_on: true };
const labels = (buttons: { label: string }[]) => buttons.map((b) => b.label);
const everything: Action[] = ["move", "edit_contact", "call_again", "do_not_call", "delete"];

describe("the contract calls", () => {
  it("confirms consent for an opening and changes the password", async () => {
    const fetcher = vi.fn((...call: Parameters<typeof fetch>) => (void call, Promise.resolve(new Response("{}"))));
    const http = createHttpSource(fetcher);
    await http.confirmContact("o1");
    await http.changePassword({ current: "a", new: "b" });
    expect(fetcher.mock.calls.map((c) => [c[1]?.method, c[0]])).toEqual([
      ["POST", "/api/openings/o1/confirm-contact"], ["POST", "/api/users/me/password"],
    ]);
  });
});

describe("queueing a call", () => {
  const who = { state: "check" as const, has_call: true, allowed_actions: ["call_again"] as Action[] };
  const at = { paused: false, windowOpen: true };

  it("says whether and when, and that a Check person moves to Matched", () => {
    expect(queueCallText(who, at)).toContain("This moves them to Matched.");
    expect(queueCallText(who, at)).toContain("as soon as a line is free");
    expect(queueCallText(who, { ...at, paused: true })).toContain("All calling is paused");
    expect(queueCallText(who, { paused: false, windowOpen: false, hours: "10:00 to 19:00" })).toContain("10:00 to 19:00");
    expect(queueCallText({ ...who, allowed_actions: ["confirm_contact"] }, at)).toContain("No call is made until you confirm");
    expect(queueCallText({ ...who, state: "shortlisted" }, at)).not.toContain("Matched");
  });

  it("is not offered while calling is off or the opening is closed", () => {
    const person = { state: "unreachable" as const, reason: null, attempts: 3, allowed_actions: everything };
    expect(labels(actionButtons(person, open))).toContain("Queue a call");
    const off = labels(actionButtons(person, { status: "open", calling_on: false }));
    expect(off).not.toContain("Queue a call");
    expect(off).toContain("Turn calling on");
    const closed = labels(actionButtons(person, { status: "closed", calling_on: false }));
    expect(closed).not.toContain("Queue a call");
    expect(closed).not.toContain("Turn calling on");
  });
});

describe("the main button per state", () => {
  const first = (state: State, reason: Reason | null, extra: object = {}) =>
    actionButtons({ state, reason, allowed_actions: everything, ...extra }, open);

  it("turns calling on for someone not queued because it is off", () => {
    const buttons = actionButtons({ state: "matched", reason: "calling_off", allowed_actions: ["move"] },
      { status: "open", calling_on: false });
    expect(buttons[0]).toMatchObject({ label: "Turn calling on", primary: true });
  });

  it("gives a shortlisted person none, with Move to Matched under More", () => {
    const buttons = first("shortlisted", null);
    expect(buttons.some((b) => b.primary)).toBe(false);
    expect(buttons.find((b) => b.to === "matched")?.more).toBe(true);
  });

  it("shows Shortlist and Not matched together for answers to check", () => {
    const buttons = first("check", "answers_miss");
    expect(buttons[0]).toMatchObject({ to: "shortlisted", primary: true });
    expect(buttons.find((b) => b.to === "not_matched")?.bar).toBe(true);
  });

  it("asks for the contact details of an unread resume, with nothing to shortlist on", () => {
    const buttons = first("needs_attention", "could_not_read");
    expect(buttons[0]).toMatchObject({ key: "edit_contact", primary: true });
    expect(buttons.map((b) => b.to)).not.toContain("shortlisted");
    expect(buttons.map((b) => b.to)).not.toContain("matched");
  });

  it("offers no redial to a number that refuses calls, or a wrong one, and a record button where the text says so", () => {
    const refused = { attempts: 1, calls: [{ failure_reason: "This number is registered as do not disturb." }] };
    const buttons = first("needs_attention", "call_failed", refused);
    expect(labels(buttons)).not.toContain("Queue a call");
    expect(buttons[0].label).toBe("Record what happened");
    expect(labels(first("needs_attention", "wrong_number", { attempts: 1 }))).not.toContain("Queue a call");
    // A changed number starts the attempts again.
    expect(labels(first("needs_attention", "wrong_number", { attempts: 0 }))).toContain("Queue a call");
    for (const reason of ["no_result", "incomplete_call", "callback_limit", "wants_person"] as const) {
      expect(labels(first("needs_attention", reason, { attempts: 1 }))).toContain("Record what happened");
    }
  });
});

describe("what is said about a person", () => {
  const base = { attempts: 0, next_call_at: null, reason: null };

  it("names who decided Not matched", () => {
    const history = [{ at: "", actor: "Asha", text: "Moved to Not matched." }, { at: "", actor: "System", text: "x" }];
    expect(explain({ ...base, state: "not_matched", decided_by: "recruiter", history }, 0)).toBe("Marked not matched by Asha.");
  });

  it("never leaves the next step empty", () => {
    const states: State[] = ["check", "not_matched", "matched", "queued", "calling", "shortlisted", "unreachable",
      "not_interested", "do_not_call", "needs_attention"];
    for (const state of states) expect(explain({ ...base, state }, 0), state).not.toBe("");
  });

  it("calls only people who are waiting Waiting", () => {
    expect(["check", "queued", "needs_attention", "matched"].every((s) => isWaiting({ state: s as State }))).toBe(true);
    expect(["calling", "shortlisted", "unreachable", "not_interested", "do_not_call", "not_matched"]
      .some((s) => isWaiting({ state: s as State }))).toBe(false);
    expect(statusOf({ ...base, state: "queued", attempts: 1, next_call_at: "2026-12-31T08:00:00Z", last_call_status: "connected" }, 0)
      .label).toContain("Call later");
  });
});

describe("forms and safety", () => {
  it("keeps this person's settings edits when another saves", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, max_attempts: 5 },
      { ...DEFAULT_SETTINGS, max_parallel: 9, version: 2 });
    expect(merged).toMatchObject({ max_attempts: 5, max_parallel: 9, version: 2 });
  });

  it("keeps calling hours inside 08:00-21:00 and passwords at 10 characters", () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, window_start: "07:30", window_end: "21:30" }))
      .toMatchObject({ window_start: expect.any(String), window_end: expect.any(String) });
    expect(validateSettings({ ...DEFAULT_SETTINGS, window_start: "08:00", window_end: "21:00" })).toEqual({});
    expect(Object.keys(validatePassword({ current: "", new: "short" }))).toEqual(["current", "new"]);
  });

  it("does not reuse a removed question id", () => {
    const one = [{ id: "q1", text: "a", kind: "yes_no" as const, accept: null }];
    expect(newQuestionId(one, new Set(["q2"]))).toBe("q3");
  });

  it("refuses addresses with control characters and survives blocked storage", () => {
    expect(safeNext("/\t/evil.example")).toBe("/");
    expect(safeNext("/\n/evil.example")).toBe("/");
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } });
    expect(read("localStorage", "k")).toBeNull();
    expect(() => write("localStorage", "k", "v")).not.toThrow();
    vi.unstubAllGlobals();
  });

  it("does not pass the webhook through the web proxy", async () => {
    const rules = (await nextConfig.rewrites!()) as { source: string; destination: string }[];
    const matches = (path: string) => rules.some((rule) => getPathMatch(rule.source)(path) !== false);
    expect(matches("/api/openings/1")).toBe(true);
    expect(matches("/api/overview")).toBe(true);
    expect(matches("/api/webhooks/sarvam/secret")).toBe(false);
    // A deeper path reaches the api whole.
    const params = getPathMatch(rules[0].source)("/api/openings/1/uploads");
    const to = prepareDestination({
      appendParamsToQuery: true, destination: rules[0].destination,
      params: params as Record<string, string>, query: {},
    });
    expect(to.parsedDestination.pathname).toBe("/api/openings/1/uploads");
  });

  it("writes a phone number without an apostrophe", () => {
    expect(toCsv([["+91 00000 00012", "=1+1"]])).toBe("\uFEFF+91 00000 00012,'=1+1\r\n");
  });
});

describe("the demo does what the server does", () => {
  it("says the server's opening lines in both languages", () => {
    const script = readFileSync("../backend/app/openings/script.py", "utf8");
    for (const language of ["en", "hi"] as const) {
      for (const line of fixedLines({ language, company_name: "{company}", title: "{title}" }, "{name}")) {
        expect(script).toContain(line);
      }
    }
  });

  it("returns Hindi calls with English summaries and seeds their history", () => {
    const state = initialState();
    const pooja = state.candidates.find((c) => c.name === "Pooja Verma")!;
    expect(pooja.calls[0].summary).toBe("Answered the questions.");
    expect(pooja.history.map((h) => h.text)).toEqual(["Added from a resume.", "Call started.", "Call answered. Shortlisted."]);
  });

  it("writes one year in the singular and quotes resume lines", async () => {
    const demo = source();
    const nurse = await find(demo, "Anjali Menon");
    expect(nurse.criteria.find((c) => c.kind === "experience")?.term).toBe("1 year");
    expect(nurse.criteria[0].evidence).toContain("nursing council");
  });

  it("takes Do not call during a live call and keeps the late result", async () => {
    const demo = source();
    const neha = await find(demo, "Neha Jain");
    const after = await demo.act(neha.id, { action: "do_not_call", version: neha.version });
    expect(after.state).toBe("do_not_call");
    for (let i = 0; i < 20; i += 1) demo.demo!.next();
    const later = await demo.getCandidate(neha.id);
    expect(later.state).toBe("do_not_call");
    expect(later.calls.at(-1)!.status).toBe("connected");
    expect(later.history.at(-1)!.text).toContain("after this was changed by hand");
  });

  it("gives the newest call's ending in lists and each answer its kind", async () => {
    const demo = source();
    const dev = (await demo.listCandidates({ q: "Dev Malhotra" })).items[0];
    expect(dev.last_call_status).toBe("no_answer");
    expect((await find(demo, "Pooja Verma")).answers.map((a) => a.kind)).toEqual(["yes_no", "number"]);
  });

  it("lets answers be typed when no call connected", async () => {
    const demo = source();
    const dev = await find(demo, "Dev Malhotra");
    expect(dev.allowed_actions).toContain("edit_answers");
    expect(dev.answers.map((a) => a.value)).toEqual([null, null]);
    const saved = await demo.putAnswers(dev.id, { version: dev.version, answers: [{ question_id: "q-none", value: 1 }] });
    const typed = await demo.putAnswers(dev.id,
      { version: saved.version, answers: [{ question_id: dev.answers[0].question_id, value: 30 }] });
    expect(typed.answers[0]).toMatchObject({ value: 30, original_value: null });
  });

  it("confirms the waiting people once, for all of them", async () => {
    const demo = source();
    await demo.demo!.addSampleBatch("o-nurse", false);
    for (let i = 0; i < 40; i += 1) demo.demo!.next();
    const before = await demo.getOpening("o-nurse");
    expect(before.unconfirmed_count).toBeGreaterThan(0);
    expect((await demo.overview()).consent_waiting[0]).toMatchObject({ opening_id: "o-nurse", waiting: before.unconfirmed_count });
    expect(willBeCalled(before)).toBe(before.counts.matched - before.unconfirmed_count);
    expect(await demo.confirmContact("o-nurse")).toEqual({ confirmed: before.unconfirmed_count });
    expect((await demo.getOpening("o-nurse")).unconfirmed_count).toBe(0);
  });

  it("moves an unread resume to Check once a phone is saved", async () => {
    const demo = source();
    const id = (await demo.listCandidates({ state: ["needs_attention"], opening_id: "o-nurse" })).items
      .find((c) => c.reason === "could_not_read")!.id;
    const who = await demo.getCandidate(id);
    const after = await demo.patchCandidate(id, { phone: "+91 00000 00061", version: who.version });
    expect(after).toMatchObject({ state: "check", criteria: [] });
  });

  it("queues nothing for a wrong or refusing number moved to Matched, until it is changed", async () => {
    const demo = source();
    for (const name of ["Manoj Patel", "Farah Khan"]) {
      const who = await find(demo, name);
      expect(who.allowed_actions).not.toContain("call_again");
      const moved = await demo.act(who.id, { action: "move", to: "matched", version: who.version });
      expect(moved).toMatchObject({ state: "matched", reason: "number_unusable" });
      expect(moved.waiting_reason).toBe(explain(moved, 0));
      expect(statusOf(moved, 0).label).toBe("Not queued");
      expect(actionButtons(moved, open)[0]).toMatchObject({ label: "Correct number", primary: true });
      const changed = await demo.patchCandidate(moved.id,
        { phone: name === "Manoj Patel" ? "+91 00000 00071" : "+91 00000 00072", version: moved.version });
      expect(changed.state).toBe("queued");
    }
  });

  it("counts only open openings as needing you", async () => {
    const demo = source();
    const before = (await demo.overview()).needs_me_total;
    const nurse = await demo.getOpening("o-nurse");
    await demo.setStatus("o-nurse", { status: "closed", version: nurse.version });
    expect((await demo.overview()).needs_me_total).toBeLessThan(before);
  });
});
