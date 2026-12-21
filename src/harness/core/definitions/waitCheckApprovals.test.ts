import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const invokeMock = vi.mocked(invoke);

import type { CommandPermissionRequest, RunHost } from "../../contract";
import { gatedRunCommandTool } from "./runCommandTool";
import { WaitCheckApprovals, waitCheckApprovals, waitCheckKey } from "./waitCheckApprovals";

function host(decision: "deny" | "allow_once" = "allow_once") {
  const requests: CommandPermissionRequest[] = [];
  const value: RunHost = {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    requestPermission: vi.fn(async (request: CommandPermissionRequest) => {
      requests.push(request);
      return decision;
    }),
  };
  return { value, requests };
}

const signal = new AbortController().signal;
const check = (key: string, args = ["run", "list"]) => ({ program: "gh", args, raw: true, approval_key: key });

describe("a wait's checks", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ exit_code: 0, output: "in_progress\n", timed_out: false, cancelled: false });
  });

  it("ask once, saying the check repeats, then run without asking until the wait ends", async () => {
    const { value, requests } = host();
    const run = gatedRunCommandTool({ workspaceRoot: "/workspace", sessionId: "tab-1", host: value, onEvent: () => undefined });
    expect(await run(check("agent_wait:call-1"), signal)).toMatchObject({ ok: true });
    expect(await run(check("agent_wait:call-1"), signal)).toMatchObject({ ok: true });
    expect(requests).toHaveLength(1);
    expect(requests[0].description).toMatch(/runs again every so often until the wait ends/);
    expect(invokeMock).toHaveBeenCalledTimes(2);

    // Another command, another wait, or the same wait after it ended: asked again.
    await run(check("agent_wait:call-1", ["run", "view"]), signal);
    await run(check("agent_wait:call-2"), signal);
    waitCheckApprovals.forget("call-1");
    await run(check("agent_wait:call-1"), signal);
    expect(requests).toHaveLength(4);
  });

  it("remember nothing the user denied", async () => {
    const { value, requests } = host("deny");
    const run = gatedRunCommandTool({ workspaceRoot: "/workspace", sessionId: "tab-1", host: value, onEvent: () => undefined });
    expect(await run(check("agent_wait:call-3"), signal)).toMatchObject({ ok: false });
    await run(check("agent_wait:call-3"), signal);
    expect(requests).toHaveLength(2);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("are only calls whose key names a wait", () => {
    expect(waitCheckKey({ approval_key: "agent_wait:c" })).toBe("agent_wait:c");
    expect(waitCheckKey({ approval_key: "agent_wait:" })).toBeUndefined();
    expect(waitCheckKey({ approval_key: "other:c" })).toBeUndefined();
    expect(waitCheckKey(null)).toBeUndefined();
  });

  it("keep at most 64 approvals, dropping the oldest", () => {
    const approvals = new WaitCheckApprovals();
    const command = { program: "gh", args: [], cwd: "/w", timeoutMs: 1 };
    for (let i = 0; i < 65; i++) approvals.remember(`agent_wait:${i}`, command);
    expect(approvals.covers("agent_wait:0", command)).toBe(false);
    expect(approvals.covers("agent_wait:64", command)).toBe(true);
  });
});
