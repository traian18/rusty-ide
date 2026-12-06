// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { Chat, type Message } from "./Chat";
import { approachGuideHandlers } from "../../../harness/core/run/agentEvents";
import { guideMessageText, guideTitle } from "../guideMessage";

const workspace = vi.hoisted(() => ({ rootPath: "/ws/" as string | null, openTab: vi.fn() }));
vi.mock("../../../store", () => ({
  useWorkspaceStore: (selector: (value: typeof workspace) => unknown) => selector(workspace),
}));

const envelope = {} as never;

describe("approach guide events (T15)", () => {
  it("maps host deliveries and withheld matches to chat items, but not the model's own loads", () => {
    const log = vi.fn();
    const show = vi.fn();
    const handlers = approachGuideHandlers(log, show);
    const delivered = { id: "debug-failing-check", version: 2, source: "bundled", trigger: "signal", detail: "checks_without_progress", tokens: 500, condensed: false, text: "[approach guide: debug-failing-check v2]\nSteps." } as const;
    handlers.ApproachGuideDelivered?.(delivered, envelope);
    handlers.ApproachGuideDelivered?.({ ...delivered, trigger: "model", detail: "" }, envelope);
    handlers.ApproachGuideWithheld?.({ id: "refactor-safely", trigger: "signal", reason: "budget" }, envelope);
    handlers.ApproachGuideWithheld?.({ id: "refactor-safely", trigger: "signal", reason: "already_delivered" }, envelope);

    expect(show.mock.calls.map(([event]) => event)).toEqual([
      { kind: "approach_guide", id: "debug-failing-check", version: 2, trigger: "signal", detail: "checks_without_progress", text: delivered.text },
      { kind: "approach_guide", id: "refactor-safely", trigger: "signal", detail: "", withheld: "budget" },
    ]);
    expect(log).toHaveBeenCalledTimes(4);
    expect(guideMessageText({ kind: "approach_guide", id: "x", trigger: "signal", detail: "", withheld: "budget" })).toContain("guide budget is used");
  });

  it("draws a saved guide message folded, with guide and trigger in its accessible name", async () => {
    const messages: Message[] = [
      { id: "u", role: "user", content: "Fix the test", timestamp: "2026-12-02T10:00:00Z", phase: "query" },
      {
        id: "g", role: "system", phase: "guide", timestamp: "2026-12-02T10:00:05Z",
        content: "[approach guide: debug-failing-check v2, because: checks_without_progress]\nReproduce first.",
        guide: { id: "debug-failing-check", version: 2, trigger: "signal", detail: "checks_without_progress" },
      },
    ];
    const mount = document.createElement("div");
    const root = createRoot(mount);
    try {
      await act(async () => root.render(<Chat messages={messages} />));
      const details = mount.querySelector("details");
      expect(details).not.toBeNull();
      expect(details?.open).toBe(false);
      const summary = details?.querySelector("summary");
      expect(summary?.textContent).toContain(guideTitle({ id: "debug-failing-check", trigger: "signal" }));
      expect(summary?.getAttribute("aria-label")).toContain("debug-failing-check");
      expect(summary?.getAttribute("aria-label")).toContain("checks_without_progress");
      expect(details?.textContent).toContain("Reproduce first.");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
