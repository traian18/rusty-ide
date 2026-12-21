import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import type { CommonEvent } from "../../contract";
import { CommandJobs, type JobWork } from "../definitions/commandJobs";
import { waitCheckApprovals } from "../definitions/waitCheckApprovals";
import { RunWaits, waitOf } from "./runWaits";

const call = (id: string, args: unknown) => ({ id, name: "agent_wait", arguments: args }) as never;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(scratch: Record<string, unknown> = {}) {
  const events: CommonEvent[] = [];
  const controller = new AbortController();
  const wake = vi.fn(async () => true);
  const waits = new RunWaits((event) => events.push(event), scratch, controller.signal, wake);
  return { events, controller, wake, waits };
}

describe("waitOf", () => {
  it("reads a timed wait, capped at core's 30 minutes", () => {
    expect(waitOf(call("c1", { reason: "CI run", seconds: 120 }), 1000)).toEqual({ callId: "c1", reason: "CI run", startedAt: 1000, limitMs: 120_000 });
    expect(waitOf(call("c1", { reason: "CI run", seconds: 99_999 }))?.limitMs).toBe(30 * 60_000);
  });

  it("reads a check: its command line, interval (10s to 10m, default 60s) and limit (default 30m, up to 1h)", () => {
    const wait = waitOf(call("c2", JSON.stringify({ reason: "release", check: { program: "gh", args: ["run", "list"] }, seconds: 5, max_seconds: 7200 })));
    expect(wait).toMatchObject({ command: "gh run list", intervalMs: 10_000, limitMs: 60 * 60_000 });
    expect(waitOf(call("c3", { reason: "r", check: { program: "gh" } }))).toMatchObject({ intervalMs: 60_000, limitMs: 30 * 60_000 });
  });

  it("ignores arguments core refuses", () => {
    expect(waitOf(call("c4", { seconds: 10 }))).toBeUndefined();
    expect(waitOf(call("c5", { reason: "x" }))).toBeUndefined();
    expect(waitOf(call("c6", "not json"))).toBeUndefined();
  });
});

describe("RunWaits", () => {
  it("says when a wait starts and ends, and ignores other tools", () => {
    const { events, waits } = setup();
    waits.requested({ id: "x", name: "run_command", arguments: {} } as never);
    waits.requested(call("w1", { reason: "CI run", seconds: 60 }));
    waits.completed("other");
    waits.completed("w1");
    expect(events.map((event) => event.kind === "wait" && `${event.phase} ${event.wait.callId}`)).toEqual(["started w1", "ended w1"]);
  });

  it("ends every wait when the run settles, and forgets their check approvals", () => {
    const { events, controller, waits } = setup();
    waits.requested(call("w2", { reason: "deploy", check: { program: "gh" } }));
    const command = { program: "gh", args: [], cwd: "/w", timeoutMs: 1000 };
    waitCheckApprovals.remember("agent_wait:w2", command);
    controller.abort();
    expect(events.at(-1)).toMatchObject({ kind: "wait", phase: "ended", wait: { callId: "w2" } });
    expect(waitCheckApprovals.covers("agent_wait:w2", command)).toBe(false);
  });

  it("wakes a running wait when a background job finishes, and marks the job as told", async () => {
    const jobs = new CommandJobs(() => undefined);
    const { wake, waits } = setup({ commandJobs: jobs });
    waits.requested(call("w3", { reason: "CI run", seconds: 600 }));
    let finish!: () => void;
    const work: JobWork = () => new Promise((resolve) => { finish = () => resolve({ ok: false, error: "2 tests failed\nmore" }); });
    jobs.start("run_check test", work);
    finish();
    await tick();
    expect(wake).toHaveBeenCalledWith("w3", expect.stringMatching(/^background job-1 \(run_check test\) finished and failed: 2 tests failed\. Call job_output with id "job-1"/));
    expect(jobs.notices()).toEqual([]);
  });

  it("leaves a finished job alone when nothing waits", async () => {
    const jobs = new CommandJobs(() => undefined);
    const { wake, waits } = setup({ commandJobs: jobs });
    waits.requested(call("w4", { reason: "CI run", seconds: 600 }));
    waits.completed("w4");
    jobs.start("run_check lint", async () => ({ ok: true, output: "ok" }));
    await tick();
    expect(wake).not.toHaveBeenCalled();
    expect(jobs.notices()).toHaveLength(1);
  });
});
