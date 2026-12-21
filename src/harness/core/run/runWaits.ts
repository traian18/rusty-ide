// The waits of a run: its agents' `agent_wait` calls (the chat's own agent, or a workflow step's).
// rusty-core runs each wait and ends it; the IDE shows it with a countdown, wakes it when one of
// the run's background jobs finishes, and says it ended once the run settles (a cancelled run
// reports no result for its calls).

import { invoke } from "@tauri-apps/api/core";
import type { ToolCall } from "@rusty/harness-sdk";
import type { AgentWait, CommonEvent } from "../../contract";
import type { CommandJobs } from "../definitions/commandJobs";
import { waitCheckApprovals } from "../definitions/waitCheckApprovals";

export const AGENT_WAIT_TOOL = "agent_wait";

// rusty-core's bounds (wait_tool.rs), so the countdown shows the limit core applies. A run's
// waiting budget can still end a wait sooner; its result says so.
const MAX_TIMED_MS = 30 * 60_000;
const MAX_CHECK_MS = 60 * 60_000;
const DEFAULT_CHECK_MS = 30 * 60_000;
const DEFAULT_INTERVAL_MS = 60_000;
const MIN_INTERVAL_MS = 10_000;
const MAX_INTERVAL_MS = 10 * 60_000;

/** Wakes the wait running as tool call `callId`; without `event`, a "Check now". */
export type WakeWait = (callId: string, event?: string) => Promise<boolean>;

const wakeInCore: WakeWait = (callId, event) => invoke<boolean>("harness_wake_wait", { callId, event: event ?? null });

const seconds = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value * 1000 : undefined);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The wait an `agent_wait` call asks for, as the IDE shows it; undefined for arguments core will refuse. */
export function waitOf(call: ToolCall, now = Date.now()): AgentWait | undefined {
  const raw: unknown = typeof call.arguments === "string" ? safeParse(call.arguments) : call.arguments;
  if (!raw || typeof raw !== "object") return undefined;
  const args = raw as { reason?: unknown; seconds?: unknown; max_seconds?: unknown; check?: { program?: unknown; args?: unknown } };
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!reason) return undefined;
  const check = args.check && typeof args.check === "object" && typeof args.check.program === "string" ? args.check : undefined;
  if (!check) {
    const timed = seconds(args.seconds);
    return timed === undefined ? undefined : { callId: call.id, reason, startedAt: now, limitMs: Math.min(timed, MAX_TIMED_MS) };
  }
  const commandArgs = Array.isArray(check.args) ? check.args.filter((arg): arg is string => typeof arg === "string") : [];
  return {
    callId: call.id,
    reason,
    startedAt: now,
    limitMs: Math.min(seconds(args.max_seconds) ?? DEFAULT_CHECK_MS, MAX_CHECK_MS),
    command: [check.program as string, ...commandArgs].join(" "),
    intervalMs: clamp(seconds(args.seconds) ?? DEFAULT_INTERVAL_MS, MIN_INTERVAL_MS, MAX_INTERVAL_MS),
  };
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class RunWaits {
  private readonly active = new Map<string, AgentWait>();
  private stopListening: (() => void) | undefined;

  /** `scratch` is the run's, where its background jobs live; `signal` aborts when the run settles. */
  constructor(
    private readonly emit: (event: CommonEvent) => void,
    private readonly scratch: Record<string, unknown>,
    signal: AbortSignal | undefined,
    private readonly wake: WakeWait = wakeInCore,
  ) {
    signal?.addEventListener("abort", () => this.endAll(), { once: true });
  }

  /** A tool call was requested: a wait starts. */
  requested(call: ToolCall): void {
    if (call.name !== AGENT_WAIT_TOOL) return;
    const wait = waitOf(call);
    if (!wait) return;
    this.active.set(wait.callId, wait);
    this.listenForJobs();
    this.emit({ kind: "wait", phase: "started", wait });
  }

  /** A tool call finished: a wait ends. */
  completed(callId: string): void {
    const wait = this.active.get(callId);
    if (!wait) return;
    this.active.delete(callId);
    waitCheckApprovals.forget(callId);
    this.emit({ kind: "wait", phase: "ended", wait });
  }

  private endAll(): void {
    for (const callId of [...this.active.keys()]) this.completed(callId);
    this.stopListening?.();
  }

  /** A background job that finishes while the agent waits ends the wait: the agent has news. */
  private listenForJobs(): void {
    if (this.stopListening) return;
    const jobs = this.scratch.commandJobs as CommandJobs | undefined;
    if (!jobs) return;
    this.stopListening = jobs.onFinish((job) => {
      if (this.active.size === 0) return;
      jobs.announce(job.id);
      const event = `background ${job.id} (${job.label}) finished${job.ok ? "" : " and failed"}: ${job.verdict || "no output"}. Call job_output with id "${job.id}" for its full result`;
      for (const callId of this.active.keys()) void this.wake(callId, event).catch(() => undefined);
    });
  }
}
