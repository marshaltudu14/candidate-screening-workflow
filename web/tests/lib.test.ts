import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SARVAM_PROMPT } from "@/lib/sarvamPrompt";
import { actionButtons } from "@/lib/actions";
import { createHttpSource } from "@/lib/api/http";
import { toCsv } from "@/lib/csv";
import { EMPTY_OPENING, formError, parseSkills, shortensRetention,validateOpening, validateSettings, DEFAULT_SETTINGS } from "@/lib/openingForm";
import { safeNext } from "@/lib/safeNext";
import { explain, phoneText, statusOf } from "@/lib/status";

const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("http source", () => {
  it("marks writes, keeps reads plain and repeats the state filter", async () => {
    const fetcher = vi.fn((...call: Parameters<typeof fetch>) => (void call, answer({})));
    const source = createHttpSource(fetcher);
    await source.setPaused(true);
    await source.listCandidates({ state: ["check", "needs_attention"], page: 2 });
    expect(fetcher.mock.calls[0][0]).toBe("/api/pause");
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ "X-Requested-With": "web" });
    expect(fetcher.mock.calls[1][0]).toBe("/api/candidates?state=check&state=needs_attention&page=2");
    expect(fetcher.mock.calls[1][1]?.headers).toEqual({});
  });

  it("passes the server's message and fields on", async () => {
    const source = createHttpSource(() => answer({ error: { code: "invalid", message: "No.", fields: { phone: "Bad" } } }, 422));
    await expect(source.getSettings()).rejects.toMatchObject({ code: "invalid", message: "No.", fields: { phone: "Bad" } });
    const offline = createHttpSource(() => Promise.reject(new TypeError("down")));
    await expect(offline.me()).rejects.toMatchObject({ code: "offline" });
  });

  it("sends a large pile in groups of 20", async () => {
    const fetcher = vi.fn((...call: Parameters<typeof fetch>) => (void call, answer({ id: "u1", files: [] })));
    const progress = vi.fn();
    const files = Array.from({ length: 45 }, (_, i) => new File(["x"], `${i}.pdf`));
    await createHttpSource(fetcher).uploadFiles("o1", files, true, progress);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenLastCalledWith(45, 45);
  });
});

describe("the Sarvam agent prompt", () => {
  it("is the one in the README", () => {
    const readme = readFileSync("../README.md", "utf8").replace(/\r/g, "");
    const block = /```text\n([\s\S]*?)\n {0,3}```/.exec(readme)![1];
    expect(SARVAM_PROMPT).toBe(block.replace(/^ {3}/gm, ""));
  });
});

describe("forms", () => {
  it("asks before a retention change that deletes sooner", () => {
    expect([shortensRetention(180, 30), shortensRetention(0, 3650)]).toEqual([true, true]);
    expect([shortensRetention(30, 180), shortensRetention(30, 0), shortensRetention(30, 30)]).toEqual([false, false, false]);
  });

  it("names what is missing", () => {
    expect(Object.keys(validateOpening(EMPTY_OPENING))).toEqual(["title", "company_name", "must_have"]);
    expect(parseSkills("Spring Boot, Spring\n\n Java ")).toEqual([
      { term: "Spring Boot", aliases: ["Spring"] }, { term: "Java", aliases: [] },
    ]);
    expect(validateSettings({ ...DEFAULT_SETTINGS, window_end: "09:00", days: [], max_attempts: 9 }))
      .toMatchObject({ window_end: expect.any(String), days: expect.any(String), max_attempts: expect.any(String) });
  });
});

describe("what the recruiter sees", () => {
  it("offers only allowed actions, the usual next step first", () => {
    const buttons = actionButtons({ state: "check", reason: "answers_miss", allowed_actions: ["move", "delete"] });
    expect(buttons[0]).toMatchObject({ label: "Shortlist" });
    expect(buttons.map((b) => b.key)).not.toContain("call_again");
    expect(actionButtons({ state: "calling", reason: null, allowed_actions: [] })).toEqual([]);
  });

  it("words a queued retry by what happened and the saved attempts", () => {
    const base = { state: "queued" as const, reason: null, attempts: 2, next_call_at: "2026-12-31T08:00:00Z" };
    const now = Date.parse("2026-12-31T05:00:00Z");
    expect(statusOf(base, now, 5).label).toBe("Call later, 13:30");
    // Lists carry no calls, only how the newest one ended.
    expect(statusOf({ ...base, last_call_status: "no_answer" }, now, 5).label).toBe("No answer, attempt 2 of 5");
    expect(statusOf({ ...base, last_call_status: "busy" }, now, 5).label).toBe("No answer, attempt 2 of 5");
  });

  it("leaves Called empty and offers to queue a call for someone never called", () => {
    const base = { attempts: 0, next_call_at: null, reason: null, has_call: false };
    expect(statusOf({ ...base, state: "queued" }, 0).track).toEqual(["done", "done", "empty", "empty"]);
    expect(statusOf({ ...base, state: "shortlisted" }, 0).track).toEqual(["good", "good", "empty", "good"]);
    const buttons = actionButtons({ state: "check", reason: null, has_call: false, allowed_actions: ["call_again"] });
    expect(buttons[0].label).toBe("Queue a call");
  });

  it("says why a queued person waits and who asked for Do not call", () => {
    const base = { attempts: 0, next_call_at: null, reason: null };
    expect(explain({ ...base, state: "queued", waiting_reason: "Waiting for a free line." }, 0)).toBe("Waiting for a free line.");
    expect(explain({ ...base, state: "do_not_call", opted_out_by: "recruiter" }, 0)).not.toContain("They asked");
    expect(explain({ ...base, state: "do_not_call", opted_out_by: "candidate" }, 0)).toContain("They asked");
    expect(phoneText("+919876543210")).toBe("+91 98765 43210");
    expect(formError({ message: "Check the marked fields.", fields: { email: "Bad" } }, (k) => k === "email")).toBeUndefined();
  });

  it("quotes cells that would run as formulas and follows only local addresses", () => {
    expect(toCsv([["+91 1", "a,b"]])).toBe("\uFEFF'+91 1,\"a,b\"\r\n");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/candidates/view?id=1")).toBe("/candidates/view?id=1");
  });
});
