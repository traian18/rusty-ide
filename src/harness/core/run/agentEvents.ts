// Routing a session's events to their handlers, and the progress lines a
// run logs for them.

import type { AgentEvent, AgentEventEnvelope, ToolResultSummary } from "@rusty/harness-sdk";
import type { CommonEvent } from "../../contract";
import type { BridgeEvent } from "../engine/CoreEngineClient";

type VariantOf<E> = E extends unknown ? keyof E : never;
export type AgentEventKind = VariantOf<AgentEvent>;
export type PayloadOf<Kind extends AgentEventKind> = Extract<AgentEvent, Record<Kind, unknown>>[Kind];

/** A handler per agent event variant; a variant without one is ignored. */
export type AgentEventHandlers = {
  [Kind in AgentEventKind]?: (payload: PayloadOf<Kind>, envelope: AgentEventEnvelope) => void;
};

export function dispatchAgentEvent(handlers: AgentEventHandlers, envelope: AgentEventEnvelope): void {
  const event = envelope.event as AgentEvent;
  const kind = Object.keys(event)[0] as AgentEventKind;
  const handler = handlers[kind] as ((payload: unknown, envelope: AgentEventEnvelope) => void) | undefined;
  handler?.((event as Record<string, unknown>)[kind], envelope);
}

/** A handler per bridge event kind. */
export type BridgeEventHandlers = {
  [Kind in BridgeEvent["kind"]]: (data: Extract<BridgeEvent, { kind: Kind }>["data"]) => void;
};

export function dispatchBridgeEvent(handlers: Partial<BridgeEventHandlers>, event: BridgeEvent): void {
  const handler = handlers[event.kind] as ((data: unknown) => void) | undefined;
  handler?.(event.data);
}

const CHILD_OWNED: AgentEventKind[] = ["Completed", "Failed", "AssistantTextDelta"];

/** A subagent's terminal events and text belong to the subagent: they must
 * not settle the parent's task or count as its final response. They remain
 * in the trace. */
export function isChildOwnedEvent(envelope: AgentEventEnvelope): boolean {
  if (!envelope.parent_agent_id) return false;
  return CHILD_OWNED.some((kind) => kind in (envelope.event as object));
}

const TOOL_DETAIL_FIELDS = ["request", "query", "question", "target", "command", "cmd", "program", "path", "filename", "file_path", "url", "mode"];

function boundedText(value: string, limit: number): string {
  const text = value.trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/** Selected descriptive arguments, excluding potentially large file contents. */
export function toolCallDetail(args: unknown): string {
  if (!args || typeof args !== "object") return "";
  const record = args as Record<string, unknown>;
  const details = TOOL_DETAIL_FIELDS.flatMap((key) => {
    const value = record[key];
    return typeof value === "string" && value.trim() ? [`${key}: ${boundedText(value, 400)}`] : [];
  });
  return details.length ? `: ${details.join("; ")}` : "";
}

export function toolCompletedMessage(result: ToolResultSummary): string {
  return result.has_error ? "Tool call failed." : "Tool call completed.";
}

export function completionGateMessage(gate: PayloadOf<"CompletionGateEvaluated">): string {
  const checks = gate.failed_checks.join(", ");
  if (gate.passed) {
    return checks ? `Completion gate passed; out of attempts, so these were waived: ${checks}.` : "Completion gate passed.";
  }
  return gate.continuing
    ? `Completion gate rejected the answer (${checks}); the agent continues.`
    : `Completion gate not passed (${checks}).`;
}

/** Behavior layer: what the active profile did, so its effect is visible in
 * the run's progress log. */
export const BEHAVIOR_LOGS = {
  ProfileChanged: (change: PayloadOf<"ProfileChanged">) => `Behavior profile: ${change.from} → ${change.to}`,
  BehaviorRuleFired: (fired: PayloadOf<"BehaviorRuleFired">) => `Rule ${fired.rule_id} (${fired.event}): ${fired.action}`,
  ToolCallDenied: (denied: PayloadOf<"ToolCallDenied">) => `Denied by behavior profile: ${denied.reason}`,
  CompletionGateEvaluated: completionGateMessage,
  SupervisionSignal: supervisionMessage,
  SupervisorAdvised: supervisorAdvisedMessage,
};

/** The supervisor's review: what it decided, for the progress log. */
export function supervisorAdvisedMessage(advice: PayloadOf<"SupervisorAdvised">): string {
  const when = advice.blocking ? "at the final answer" : `on ${advice.signal}`;
  const text = advice.message.trim();
  return `Supervisor review ${when}: ${advice.verdict}${text ? ` — ${text}` : ""}`;
}

/** The run monitor's signals and the supervisor's reviews: both go to the progress log; a review
 * that changes the run is also shown in the chat (a `supervisor` event). */
export function supervisionHandlers(
  log: (message: string) => void,
  show: (event: Extract<CommonEvent, { kind: "supervisor" }>) => void,
): Pick<AgentEventHandlers, "SupervisionSignal" | "SupervisorAdvised"> {
  return {
    SupervisionSignal: (signal) => log(supervisionMessage(signal)),
    SupervisorAdvised: (advice) => {
      log(supervisorAdvisedMessage(advice));
      const verdict = shownAdvice(advice);
      if (verdict) show({ kind: "supervisor", verdict, message: advice.message, blocking: advice.blocking, signal: advice.signal });
    },
  };
}

type GuideEvent = Extract<CommonEvent, { kind: "approach_guide" }>;

/** Approach guide deliveries and withheld matches: a line in the progress log and a folded
 * item in the chat. A guide the model loaded itself is already visible as its tool call. */
export function approachGuideHandlers(
  log: (message: string) => void,
  show: (event: GuideEvent) => void,
): Pick<AgentEventHandlers, "ApproachGuideDelivered" | "ApproachGuideWithheld"> {
  return {
    ApproachGuideDelivered: (delivered) => {
      log(`Approach guide ${delivered.id} v${delivered.version} (${delivered.trigger}${delivered.detail ? `: ${delivered.detail}` : ""}).`);
      if (delivered.trigger === "model") return;
      show({ kind: "approach_guide", id: delivered.id, version: delivered.version, trigger: delivered.trigger, detail: delivered.detail, text: delivered.text });
    },
    ApproachGuideWithheld: (withheld) => {
      log(`Approach guide ${withheld.id} matched (${withheld.trigger}) but was withheld: ${withheld.reason}.`);
      if (withheld.reason === "already_delivered") return;
      show({ kind: "approach_guide", id: withheld.id, trigger: withheld.trigger, detail: "", withheld: withheld.reason });
    },
  };
}

/** Verdicts the chat shows as a Supervisor message; the rest stay in the log. */
export function shownAdvice(advice: PayloadOf<"SupervisorAdvised">): "steer" | "replan" | "decide" | "blocked" | undefined {
  const { verdict } = advice;
  return verdict === "on_track" || verdict === "error" ? undefined : verdict;
}

/** The run monitor: a counter that reached a level, or a decision point. */
export function supervisionMessage(signal: PayloadOf<"SupervisionSignal">): string {
  if (signal.decision_point) return `Supervisor (${signal.level}): ${signal.message}`;
  return `Supervisor (${signal.level}): ${signal.key} reached ${signal.value}.`;
}
