import { describe, expect, it } from "vitest";
import { applyWait, clock, waitLine } from "./waits";

const wait = { callId: "c1", reason: "CI run #70", startedAt: 0, limitMs: 30 * 60_000 };

describe("chat waits", () => {
  it("adds a started wait once and removes it when it ends", () => {
    const shown = applyWait(applyWait([], "started", wait), "started", { ...wait, reason: "again" });
    expect(shown).toEqual([{ ...wait, reason: "again" }]);
    expect(applyWait(shown, "ended", wait)).toEqual([]);
  });

  it("shows how long it waited of its limit, and its check", () => {
    expect(clock(65_000)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(waitLine(wait, 90_000)).toBe("Waiting 1:30 / 30:00: CI run #70");
    expect(waitLine({ ...wait, command: "gh run list", intervalMs: 60_000 }, 0)).toBe("Waiting 0:00 / 30:00: CI run #70 (checking `gh run list` every 60s)");
  });
});
