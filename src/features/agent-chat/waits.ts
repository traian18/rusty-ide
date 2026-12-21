// The waits a chat shows: its run's `agent_wait` calls in progress, from the run's `wait` events.

import type { AgentWait } from "../../harness/contract";

/** `waits` after a wait started or ended; a start already shown is updated in place. */
export function applyWait(waits: AgentWait[], phase: "started" | "ended", wait: AgentWait): AgentWait[] {
  const others = waits.filter((shown) => shown.callId !== wait.callId);
  return phase === "started" ? [...others, wait] : others;
}

/** `m:ss`, or `h:mm:ss` from an hour on. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const two = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/** The line a wait shows at `now`: how long it has waited of its limit, and what for. */
export function waitLine(wait: AgentWait, now: number): string {
  const waited = `${clock(now - wait.startedAt)} / ${clock(wait.limitMs)}`;
  if (!wait.command) return `Waiting ${waited}: ${wait.reason}`;
  const every = Math.round((wait.intervalMs ?? 60_000) / 1000);
  return `Waiting ${waited}: ${wait.reason} (checking \`${wait.command}\` every ${every}s)`;
}
