import { describe, expect, it } from "vitest";
import { createDemoSource, STORAGE_KEY } from "@/lib/demo/source";
import { initialState } from "@/lib/demo/fixtures";
import { nextOpen } from "@/lib/demo/rules";
import { DEFAULT_SETTINGS } from "@/lib/openingForm";

function memory(initial?: string) {
  const data = new Map<string, string>(initial ? [[STORAGE_KEY, initial]] : []);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}
const inputOf = async (source: ReturnType<typeof createDemoSource>, id: string) => {
  const o = await source.getOpening(id);
  return {
    title: o.title, company_name: o.company_name, language: o.language, must_have: o.must_have,
    good_to_have: o.good_to_have, min_years: o.min_years, location: o.location, education: o.education,
    call_context: o.call_context, assistant_instructions: o.assistant_instructions, faq: o.faq,
    questions: o.questions, rules: o.rules, version: o.version,
  };
};
const find = async (source: ReturnType<typeof createDemoSource>, q: string) =>
  source.getCandidate((await source.listCandidates({ q })).items[0].id);

describe("sample data", () => {
  it("uses sample numbers only and covers every needs-attention reason", () => {
    const state = initialState();
    for (const who of state.candidates) if (who.phone) expect(who.phone).toMatch(/^\+91 00000 000\d\d$/);
    const reasons = new Set(state.candidates.map((c) => c.reason));
    for (const reason of ["could_not_read", "no_phone", "wrong_number", "wants_person", "call_failed", "no_result",
      "incomplete_call", "callback_limit", "doubtful_match", "answers_miss"]) expect(reasons).toContain(reason);
    expect(state.openings).toHaveLength(3);
  });

  it("plays a sample batch with calling on to every kind of ending, then resets", async () => {
    const source = createDemoSource(memory());
    let nurse = await source.getOpening("o-nurse");
    await source.demo!.addSampleBatch("o-nurse", true);
    for (let i = 0; i < 80; i += 1) source.demo!.next();
    nurse = await source.getOpening("o-nurse");
    expect(nurse.pending_files).toBe(0);
    await source.setCalling("o-nurse", { on: true, version: nurse.version });
    let most = 0;
    for (let i = 0; i < 80; i += 1) {
      source.demo!.next();
      most = Math.max(most, (await source.overview()).live_calls.length);
    }
    expect(most).toBeLessThanOrEqual(4);
    const counts = (await source.getOpening("o-nurse")).counts;
    expect(counts.queued).toBe(0);
    for (const state of ["shortlisted", "unreachable", "not_interested", "do_not_call", "needs_attention", "check", "not_matched"] as const) {
      expect(counts[state], state).toBeGreaterThan(0);
    }
    source.demo!.reset();
    expect((await source.getOpening("o-nurse")).calling_on).toBe(false);
  });

  it("queues nobody from a batch without the contact confirmation", async () => {
    const source = createDemoSource(memory());
    await source.demo!.addSampleBatch("o-dev", false);
    source.demo!.next();
    const priya = await find(source, "Priya Das");
    expect(priya.reason).toBe("no_contact_confirmation");
    expect(priya.allowed_actions).toContain("confirm_contact");
  });
});

describe("acting on a candidate", () => {
  it("refuses an older version and a live call", async () => {
    const source = createDemoSource(memory());
    const rohan = await find(source, "Rohan Bose");
    await source.act(rohan.id, { action: "move", to: "not_matched", version: rohan.version });
    await expect(source.act(rohan.id, { action: "move", to: "check", version: rohan.version }))
      .rejects.toMatchObject({ code: "stale_version" });
    const live = await find(source, "Neha Jain");
    expect(live.allowed_actions).toEqual(["do_not_call"]);
    await expect(source.deleteCandidate(live.id, live.version)).rejects.toMatchObject({ code: "call_in_progress" });
  });

  it("takes a number out of the queue everywhere on Do not call, and lifting needs a reason", async () => {
    const source = createDemoSource(memory());
    const kabir = await find(source, "Kabir Sethi");
    const after = await source.act(kabir.id, { action: "do_not_call", version: kabir.version });
    expect(after.state).toBe("do_not_call");
    await expect(source.act(kabir.id, { action: "lift_do_not_call", version: after.version }))
      .rejects.toMatchObject({ code: "invalid" });
    const lifted = await source.act(kabir.id, { action: "lift_do_not_call", reason: "Misheard on the call", version: after.version });
    expect(lifted.state).toBe("check");
  });

  it("keeps the original of a corrected answer and leaves the state", async () => {
    const source = createDemoSource(memory());
    const arjun = await find(source, "Arjun Yadav");
    const fixed = await source.putAnswers(arjun.id, { version: arjun.version, answers: [{ question_id: "shifts", value: true }] });
    expect(fixed.answers[0]).toMatchObject({ value: true, original_value: false, accepted: true });
    expect(fixed.state).toBe("check");
  });

  it("removes a deleted candidate from lists and export", async () => {
    const source = createDemoSource(memory());
    const pooja = await find(source, "Pooja Verma");
    await source.deleteCandidate(pooja.id, pooja.version);
    await expect(source.getCandidate(pooja.id)).rejects.toMatchObject({ code: "not_found" });
    expect(await (await source.exportShortlist("o-voice")).blob.text()).not.toContain("Pooja");
  });
});

describe("configurable filters and calling rules", () => {
  it("moves sample candidates when a filter is made required, and back again", async () => {
    const source = createDemoSource(memory());
    const input = await inputOf(source, "o-nurse");
    const strict = { ...input, location: "Mysuru", rules: { ...input.rules, location_mode: "required" as const } };
    expect((await source.previewOpening("o-nurse", strict)).moving).toBeGreaterThan(0);
    expect((await find(source, "Anjali Menon")).state).toBe("matched");
    await source.updateOpening("o-nurse", strict);
    expect((await find(source, "Anjali Menon")).state).toBe("check");
    await source.updateOpening("o-nurse", { ...input, version: input.version + 1 });
    expect((await find(source, "Anjali Menon")).state).toBe("matched");
  });

  it("never changes a group for a filter that is only shown", async () => {
    const source = createDemoSource(memory());
    const input = await inputOf(source, "o-nurse");
    expect((await source.previewOpening("o-nurse", { ...input, location: "Mysuru" })).moving).toBe(0);
  });

  it("dials by the saved window, days and parallel calls", async () => {
    const source = createDemoSource(memory());
    const settings = await source.getSettings();
    await source.putSettings({ ...settings, window_start: "14:00", window_end: "17:00", max_parallel: 1 });
    // The two calls already live finish one by one; nothing new is dialled before 14:00.
    source.demo!.next();
    source.demo!.next();
    expect((await source.overview()).live_calls).toHaveLength(0);
    source.demo!.next();
    const overview = await source.overview();
    expect(Date.parse(overview.now)).toBeGreaterThanOrEqual(Date.parse("2026-12-31T08:30:00Z"));
    expect(overview.live_calls).toHaveLength(1);
    await expect(source.putSettings({ ...settings })).rejects.toMatchObject({ code: "stale_version" });
  });

  it("moves a time outside the window to the next allowed day", () => {
    const sunday = Date.parse("2027-01-03T06:00:00Z");
    expect(new Date(nextOpen(sunday, DEFAULT_SETTINGS)).toISOString()).toBe("2027-01-04T04:30:00.000Z");
  });
});

describe("facts and accounts", () => {
  it("names activity, says why someone waits and marks a deleted candidate's file", async () => {
    const source = createDemoSource(memory());
    await source.setPaused(true);
    const kabir = await find(source, "Kabir Sethi");
    expect(kabir).toMatchObject({ has_call: false, waiting_reason: "Calling is paused." });
    const after = await source.act(kabir.id, { action: "do_not_call", version: kabir.version });
    expect(after.opted_out_by).toBe("recruiter");
    expect((await source.activity("o-dev")).items[0]).toMatchObject({ candidate_name: "Kabir Sethi", text: "Added to Do not call." });
    await source.demo!.addSampleBatch("o-nurse", true);
    source.demo!.next();
    const priya = await find(source, "Priya Das");
    await source.deleteCandidate(priya.id, priya.version);
    const [upload] = (await source.listUploads("o-nurse")).items;
    expect(upload.files.some((f) => f.deleted)).toBe(true);
  });

  it("adds and removes recruiters, never yourself, and keeps no password", async () => {
    const store = memory();
    const source = createDemoSource(store);
    const me = await source.me();
    const added = await source.createUser({ name: "Neel", email: "Neel@example.com", password: "ten-letters" });
    expect(store.getItem(STORAGE_KEY)).not.toContain("ten-letters");
    await expect(source.createUser({ name: "Neel", email: "neel@example.com", password: "ten-letters" }))
      .rejects.toMatchObject({ fields: { email: expect.any(String) } });
    await source.deleteUser(added.id);
    await expect(source.deleteUser(me.id)).rejects.toMatchObject({ code: "not_allowed" });
    expect((await source.listUsers()).map((u) => u.id)).not.toContain(added.id);
  });
});

describe("saved changes", () => {
  it("survive a reload, and damaged ones reset with a note", async () => {
    const store = memory();
    await createDemoSource(store).setPaused(true);
    expect((await createDemoSource(store).overview()).paused).toBe(true);
    const damaged = createDemoSource(memory("{nonsense"));
    expect((await damaged.overview()).paused).toBe(false);
    expect(damaged.demo!.notice()).toMatch(/reset/);
  });
});
