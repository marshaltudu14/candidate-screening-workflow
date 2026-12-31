// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DEMO_LABEL, DemoStrip } from "@/components/shell/DemoStrip";
import { Empty, ErrorState } from "@/components/ui/States";
import { ApiError } from "@/lib/api/client";
import { createDemoSource } from "@/lib/demo/source";

afterEach(cleanup);

describe("screen states", () => {
  it("always says it is a demo and has no file input", () => {
    const { container, getByText } = render(createElement(DemoStrip, { demo: createDemoSource().demo!, now: 0 }));
    expect(getByText(DEMO_LABEL)).toBeTruthy();
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });

  it("offers a next step when empty, failed or signed out", () => {
    expect(render(createElement(Empty, { text: "No openings yet." })).getByText("No openings yet.")).toBeTruthy();
    const failed = render(createElement(ErrorState, { error: new ApiError("server_error", "That did not save."), retry: () => {} }));
    expect(failed.getByRole("button", { name: "Try again" })).toBeTruthy();
    const out = render(createElement(ErrorState, { error: new ApiError("not_signed_in", "x"), retry: () => {} }));
    expect(out.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});
