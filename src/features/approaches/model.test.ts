import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { badgeCount, editedOutsideApp, guideRuns, guideVersion, savedGuideText, versionStats, withBumpedVersion, type OutcomeRecord } from "./model";
import { recordApproachOutcome } from "./service/outcomeStore";
import { saveGuide } from "./service/guideFiles";
import type { ApproachesClient } from "./client";

const record = (version: number, outcome: OutcomeRecord["outcome"], hash = "h1", id = "debug-failing-check"): OutcomeRecord => ({
  at: "2026-12-02T10:00:00Z", run_id: `run-${version}-${outcome}`, id, version, hash, trigger: "signal", outcome, failed_checks_after: 0, signals_after: 0,
});

const guideFile = (version: number | undefined, body: string) =>
  `---\nname: debug-failing-check\ndescription: A check keeps failing\nkind: approach\n${version === undefined ? "" : `version: ${version}\n`}---\n${body}\n`;

describe("guide outcomes (T17)", () => {
  const records = [record(1, "failed"), record(1, "passed"), record(2, "stalled"), record(2, "failed"), record(2, "passed"), record(1, "failed", "h1", "other")];

  it("aggregates per version, newest first", () => {
    expect(versionStats(records, "debug-failing-check")).toEqual([
      { version: 2, deliveries: 3, passed: 1, failed: 1, stalled: 1 },
      { version: 1, deliveries: 2, passed: 1, failed: 1, stalled: 0 },
    ]);
    expect(guideRuns(records, "debug-failing-check")[0].version).toBe(2);
  });

  it("badges failed and stalled runs on the current version only", () => {
    expect(badgeCount(records, { id: "debug-failing-check", version: 2 })).toBe(2);
    expect(badgeCount(records, { id: "debug-failing-check", version: 3 })).toBe(0);
  });

  it("flags a body edited outside the app when its hash differs from the last delivery", () => {
    expect(editedOutsideApp(records, { id: "debug-failing-check", version: 2, hash: "h1" })).toBe(false);
    expect(editedOutsideApp(records, { id: "debug-failing-check", version: 2, hash: "h2" })).toBe(true);
    expect(editedOutsideApp([], { id: "debug-failing-check", version: 2, hash: "h2" })).toBe(false);
  });

  it("records an outcome with the chat id and never throws", async () => {
    const client = { recordOutcome: vi.fn().mockResolvedValue(undefined) } as unknown as ApproachesClient;
    const event = { id: "g", version: 1, hash: "h", trigger: "step", model: "small", outcome: "passed" as const, failed_checks_after: 0, signals_after: 0 };
    await recordApproachOutcome({ workspaceRoot: "/ws", runId: "r1", chatId: "chat-1" }, event, client);
    expect(client.recordOutcome).toHaveBeenCalledWith("/ws", expect.objectContaining({ run_id: "r1", chat_id: "chat-1", id: "g", outcome: "passed" }));
    const failing = { recordOutcome: vi.fn().mockRejectedValue(new Error("disk full")) } as unknown as ApproachesClient;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(recordApproachOutcome({ workspaceRoot: "/ws", runId: "r1" }, event, failing)).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe("guide versions (T17, C36)", () => {
  it("bumps the version when the body changes, adding it when missing", () => {
    expect(guideVersion(withBumpedVersion(guideFile(2, "Steps.")))).toBe(3);
    expect(guideVersion(withBumpedVersion(guideFile(undefined, "Steps.")))).toBe(2);
    expect(withBumpedVersion(guideFile(2, "Steps."))).toContain("\nSteps.\n");
  });

  it("saves a changed body as the next version, and a front-matter-only edit as it is", async () => {
    const original = guideFile(2, "Reproduce first.");
    expect(guideVersion(savedGuideText(original, guideFile(2, "Reproduce, then bisect.")))).toBe(3);
    const retitled = original.replace("A check keeps failing", "A test keeps failing");
    expect(savedGuideText(original, retitled)).toBe(retitled);
    expect(guideVersion(savedGuideText(original, guideFile(5, "New body.")))).toBe(5);

    const client = { writeFile: vi.fn().mockResolvedValue(undefined) } as unknown as ApproachesClient;
    const written = await saveGuide("/ws/.harness/skills/g/SKILL.md", original, guideFile(2, "Changed."), client);
    expect(client.writeFile).toHaveBeenCalledWith("/ws/.harness/skills/g/SKILL.md", written);
    expect(guideVersion(written)).toBe(3);
  });
});
