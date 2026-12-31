// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
// The framework's router only exists inside a running app.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: route.push, replace: route.replace }),
  useSearchParams: () => new URLSearchParams(route.query),
  usePathname: () => "/",
}));

import CandidatePage from "@/app/candidates/view/page";
import NewOpeningPage from "@/app/openings/new/page";
import OverviewPage from "@/app/page";
import SettingsPage from "@/app/settings/page";
import { Actions } from "@/components/candidate/Actions";
import { EditAnswers } from "@/components/candidate/EditAnswers";
import { SEARCH_DELAY, SearchBox } from "@/components/candidate/SearchBox";
import { OpeningForm } from "@/components/openings/OpeningForm";
import { CallOutcomes } from "@/components/overview/CallOutcomes";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { Sheet } from "@/components/ui/Sheet";
import { ConsentBanner } from "@/components/upload/ConsentBanner";
import { UploadPanel } from "@/components/upload/UploadPanel";
import { UploadSheet } from "@/components/upload/UploadSheet";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/client";
import { createDemoSource } from "@/lib/demo/source";
import { useData } from "@/lib/hooks";
import { DEFAULT_SETTINGS } from "@/lib/openingForm";

const demo = createDemoSource();
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });

beforeAll(() => {
  // jsdom has the element but not its methods.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  route.query = "";
  route.push.mockClear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const serveDemo = () => {
  for (const name of ["overview", "getSettings", "listOpenings", "getOpening", "getCandidate", "listUploads", "me", "listUsers"] as const) {
    vi.spyOn(api, name).mockImplementation(demo[name] as never);
  }
};
const byName = async (q: string) => demo.getCandidate((await demo.listCandidates({ q })).items[0].id);

describe("dialogs and forms", () => {
  it("sends the version the dialog was opened on and reports the conflict", async () => {
    const who = await byName("Dev Malhotra");
    const send = vi.spyOn(api, "act").mockRejectedValue(new ApiError("stale_version", "Someone else changed this."));
    const props = { onChanged: () => {}, onDeleted: () => {} };
    const view = render(h(Actions, { candidate: who, ...props }));
    fireEvent.click(view.getAllByRole("button", { name: "Delete candidate" })[0]);
    const remove = vi.spyOn(api, "deleteCandidate").mockRejectedValue(new ApiError("stale_version", "Changed."));
    view.rerender(h(Actions, { candidate: { ...who, version: who.version + 5 }, ...props }));
    const dialog = within(view.getByRole("dialog", { hidden: true }));
    fireEvent.click(dialog.getByRole("button", { name: "Delete candidate", hidden: true }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(who.id, who.version));
    expect(await dialog.findByText(/Close it and open it again/)).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it("has no preset result when recording what happened, and asks for one", async () => {
    const who = await byName("Meera Nair");
    const send = vi.spyOn(api, "act");
    render(h(Actions, { candidate: who, onChanged: () => {}, onDeleted: () => {} }));
    fireEvent.click(screen.getAllByRole("button", { name: "Record what happened" })[0]);
    expect((screen.getByLabelText("Result") as HTMLSelectElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save", hidden: true }));
    expect(screen.getByText("Choose a result.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not repeat the call-in-progress line beside the actions", async () => {
    const who = await byName("Neha Jain");
    render(h(Actions, { candidate: who, onChanged: () => {}, onDeleted: () => {} }));
    expect(screen.queryByText(/Call in progress/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Do not call" }).length).toBeGreaterThan(0);
  });

  it("gives a missing answer the control for its kind", async () => {
    const who = await byName("Sunita Dubey");
    const answers = who.answers.length ? who.answers : [
      { question_id: "q1", question: "Shifts?", kind: "yes_no" as const, value: null, original_value: null, accepted: null },
      { question_id: "q2", question: "Days?", kind: "number" as const, value: null, original_value: null, accepted: null },
    ];
    render(h(EditAnswers, { candidate: { ...who, answers }, pending: false, onSave: () => {}, onClose: () => {} }));
    expect(screen.getByLabelText(answers[0].question).tagName).toBe("SELECT");
    expect((screen.getByLabelText(answers[1].question) as HTMLInputElement).type).toBe("number");
  });

  it("keeps settings edits when someone else saves", () => {
    const view = render(h(SettingsForm, { saved: DEFAULT_SETTINGS, onSaved: () => {} }));
    type(view.getByLabelText("Attempts per candidate"), "5");
    view.rerender(h(SettingsForm, { saved: { ...DEFAULT_SETTINGS, max_parallel: 9, version: 2 }, onSaved: () => {} }));
    expect((view.getByLabelText("Attempts per candidate") as HTMLInputElement).value).toBe("5");
    expect((view.getByLabelText("Calls at the same time") as HTMLInputElement).value).toBe("9");
    expect(view.getByText(/Someone else saved the settings/)).toBeTruthy();
  });

  it("keeps an opening draft only for its version, drops it when clean, and asks before leaving", async () => {
    const opening = await demo.getOpening("o-dev");
    const key = "opening-draft:o-dev";
    sessionStorage.setItem(key, JSON.stringify({ version: opening.version + 1, draft: {} }));
    const view = render(h("div", null, h("a", { href: "/settings" }, "Elsewhere"), h(OpeningForm, { opening })));
    const title = view.getByLabelText("Job title") as HTMLInputElement;
    expect(title.value).toBe("Java developer");
    expect(sessionStorage.getItem(key)).toBeNull();
    type(title, "Senior developer");
    expect(JSON.parse(sessionStorage.getItem(key)!).version).toBe(opening.version);
    fireEvent.click(view.getByText("Elsewhere"));
    expect(view.getByText("Discard changes?")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Discard changes", hidden: true }));
    expect(route.push).toHaveBeenCalledWith("/settings");
  });

  it("shows a message only under the field that was left, and hints at Hindi on call text", () => {
    render(h(OpeningForm, {}));
    type(screen.getByLabelText("Job title"), "x");
    type(screen.getByLabelText("Job title"), "");
    type(screen.getByLabelText("Years of experience needed"), "2");
    fireEvent.blur(screen.getByLabelText("Job title"));
    expect(screen.getByText("Enter the job title.")).toBeTruthy();
    expect(screen.queryByText("Enter the company name.")).toBeNull();
    expect(screen.queryByText(/in Hindi/)).toBeNull();
    type(screen.getByLabelText("Call language"), "hi");
    // The job text, the instructions, the common answers and the questions.
    expect(screen.getAllByText(/in Hindi\./)).toHaveLength(4);
  });

  it("returns focus to what opened a dialog", () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const view = render(h(Sheet, { title: "T", onClose: () => {}, children: h("input", { autoFocus: true }) }));
    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe("loading", () => {
  it("never starts a refresh before the last one finished", async () => {
    vi.useFakeTimers();
    let release = () => {};
    const load = vi.fn(() => new Promise<number>((resolve) => { release = () => resolve(1); }));
    renderHook(() => useData(load, "k"));
    await act(() => vi.advanceTimersByTimeAsync(20000));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(3000); });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("searches once typing pauses", async () => {
    vi.useFakeTimers();
    const search = vi.fn();
    render(h(SearchBox, { start: "", onSearch: search }));
    type(screen.getByRole("textbox"), "a");
    type(screen.getByRole("textbox"), "as");
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DELAY));
    expect(search.mock.calls).toEqual([["as"]]);
  });

  it("offers a retry on New opening when the server cannot be reached", async () => {
    vi.spyOn(api, "getSettings").mockRejectedValue(new ApiError("offline", "You are offline."));
    render(h(NewOpeningPage));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("pages", () => {
  it("puts what needs you and live calls before the tiles and charts", async () => {
    serveDemo();
    const view = render(h(OverviewPage));
    await view.findByText("Candidates by step");
    const headings = [...view.container.querySelectorAll("h2")].map((e) => e.textContent ?? "");
    const at = (start: string) => headings.findIndex((text) => text.startsWith(start));
    expect(at("Needs you")).toBeLessThan(at("Calls in progress"));
    expect(at("Calls in progress")).toBeLessThan(at("Candidates by step"));
  });

  it("names the follow-up outcome and links nothing it cannot list", () => {
    const view = render(h(CallOutcomes, { outcomes: [{ key: "wants_person", count: 2 }] }));
    expect(view.getByText("Needs follow-up")).toBeTruthy();
    expect(view.queryByRole("link")).toBeNull();
  });

  it("dials from the phone number and hides Back and Next for someone not in the list", async () => {
    serveDemo();
    const who = await byName("Tara Iyer");
    route.query = `id=${who.id}`;
    sessionStorage.setItem("screening-queue", JSON.stringify({ ids: ["other"], from: "", path: "/candidates" }));
    render(h(CandidatePage));
    const phone = await screen.findByRole("link", { name: "+91 00000 00020" });
    expect(phone.getAttribute("href")).toBe("tel:+910000000020");
    expect(screen.queryByText("Back to list")).toBeNull();
    expect(screen.queryByText("Next")).toBeNull();
  });

  it("chooses no opening for an upload unless one is being viewed", async () => {
    serveDemo();
    render(h(UploadSheet, { onClose: () => {} }));
    expect((await screen.findByLabelText("Opening") as HTMLSelectElement).value).toBe("");
    cleanup();
    render(h(UploadSheet, { openingId: "o-voice", onClose: () => {} }));
    expect((await screen.findByLabelText("Opening") as HTMLSelectElement).value).toBe("o-voice");
  });

  it("keeps every earlier upload's results within reach", async () => {
    serveDemo();
    const upload = (id: string, filename: string) => ({
      id, contact_confirmed: true, created_at: "2026-12-30T05:00:00Z",
      files: [{ id: `${id}f`, filename, status: "added" as const, message: null, candidate_id: null }],
    });
    vi.spyOn(api, "listUploads").mockResolvedValue({ items: [upload("u2", "new.pdf"), upload("u1", "old.pdf")], total: 2, page: 1, page_size: 10 });
    render(h(UploadPanel, { openingId: "o-dev" }));
    expect(await screen.findByText("new.pdf")).toBeTruthy();
    expect(screen.getByText("old.pdf").closest("details")).not.toBeNull();
  });

  it("asks once to confirm everyone waiting", async () => {
    const opening = { ...(await demo.getOpening("o-dev")), unconfirmed_count: 3 };
    const confirm = vi.spyOn(api, "confirmContact").mockResolvedValue({ confirmed: 3 });
    render(h(ConsentBanner, { opening, onDone: () => {} }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm these 3 agreed" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm", hidden: true }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("o-dev"));
  });

  it("shows accounts and the password form only where there are accounts", async () => {
    serveDemo();
    render(h(SettingsPage));
    expect(await screen.findByText("Your password")).toBeTruthy();
    expect(screen.getByText("Recruiters")).toBeTruthy();
    expect(screen.getByText("For whoever connects phone calls").closest("details")!.open).toBe(false);
    cleanup();
    vi.spyOn(api, "capabilities", "get").mockReturnValue({ demo: true, canUpload: false, needsSignIn: false });
    render(h(SettingsPage));
    await screen.findByText("Calling hours");
    expect(screen.queryByText("Recruiters")).toBeNull();
    expect(screen.queryByText("Simulated calls")).toBeNull();
    expect(screen.queryByText("Your password")).toBeNull();
  });
});
