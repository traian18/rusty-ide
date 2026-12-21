// ============================================================
// definitions/waitCheckApprovals.ts -- one approval for all of a wait's checks.
//
// An `agent_wait` with a check runs the same command every minute or so
// until something outside the run is done (a CI build). rusty-core sends each
// of those runs to run_command with `approval_key: "agent_wait:<call id>"`,
// and strips that key from any call a model makes itself. The user approves
// the first check; the wait's later checks of exactly the same command, in
// the same folder, run without asking again. The approval ends with the wait.
// ============================================================

import type { NormalizedCommand } from "../../commandPolicy";

const PREFIX = "agent_wait:";
/** Approvals kept at once; the oldest go first (a wait that never reported its end). */
const MAX_KEPT = 64;

/** The wait a run_command call is a check of, from its arguments. */
export function waitCheckKey(args: unknown): string | undefined {
  const key = args && typeof args === "object" ? (args as { approval_key?: unknown }).approval_key : undefined;
  return typeof key === "string" && key.startsWith(PREFIX) && key.length > PREFIX.length ? key : undefined;
}

/** The dialog's text for a wait's first check. */
export function waitCheckDescription(command: NormalizedCommand): string {
  return `The agent wants to run this check while it waits for something to finish: ${[command.program, ...command.args].join(" ")}. It runs again every so often until the wait ends; approving it now covers those runs.`;
}

const signature = (command: NormalizedCommand) => JSON.stringify([command.program, command.args, command.cwd]);

export class WaitCheckApprovals {
  private readonly approved = new Map<string, string>();

  /** Whether the user already approved this exact command for the wait `key`. */
  covers(key: string, command: NormalizedCommand): boolean {
    return this.approved.get(key) === signature(command);
  }

  remember(key: string, command: NormalizedCommand): void {
    this.approved.delete(key);
    this.approved.set(key, signature(command));
    while (this.approved.size > MAX_KEPT) this.approved.delete(this.approved.keys().next().value as string);
  }

  /** The wait run as tool call `callId` ended: its checks need asking again. */
  forget(callId: string): void {
    this.approved.delete(`${PREFIX}${callId}`);
  }
}

/** The app's approvals: tool calls ids are unique, so one store serves every run. */
export const waitCheckApprovals = new WaitCheckApprovals();
