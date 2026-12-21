import type { CommonEvent } from "../../harness/contract";
import type { Todo } from "../../harness/core/definitions/todoTool";
import { mergeStepPlan } from "./plan/stepPlans";
import { scheduleTreeRefresh } from "../explorer/ui";
import { useWorkflowRunStore } from "../workflows";
import { mergeSubagent, readIncomingSubagent } from "./subagents";
import { scheduleResponseFlush, type AgentTurn } from "./ui/turn";
import { applyRequestObservation, lifecycleLine } from "./contextVisibility";
import { supervisorMessageText } from "./supervisorMessage";
import { steerDelivered } from "./steerMessage";
import { applyWait } from "./waits";
import { guideMessageText, guideTitle } from "./guideMessage";

/** What the tab tracks of one run while it goes. */
export interface RunProgress {
  /** The workflow step running now, which the status line names. */
  step?: string;
  /** Each workflow step's type, by node id. */
  stepTypes: Record<string, string>;
  /** Every file this run changed, whichever tool changed it. */
  changed: Set<string>;
  /** Called with each workflow checkpoint (an Implement run ticks its accepted tasks). */
  onCheckpoint?: (state: unknown) => void;
  /** The run's own to-do list as it last set it (a goal keeps it as its plan). */
  todos?: Todo[];
}

type EventOf<K extends CommonEvent["kind"]> = Extract<CommonEvent, { kind: K }>;
type Handlers = { [K in CommonEvent["kind"]]: (turn: AgentTurn, run: RunProgress, event: EventOf<K>) => void };

/** Sets the status line, prefixed with the workflow step running. */
function setRunLabel(turn: AgentTurn, run: RunProgress, label: string) {
  turn.ui.setStreamingLabel(run.step ? `${run.step} · ${label}` : label);
}

function onLog(turn: AgentTurn, run: RunProgress, { message }: EventOf<"log">) {
  turn.activity.append(message, "tool");
  turn.activity.scheduleFlush();
  if (message.startsWith("Calling ")) setRunLabel(turn, run, message.replace(/\.\.\.$/, "…"));
  else if (message.includes("completed") || message.includes("failed")) setRunLabel(turn, run, "Processing results…");
}

function onResearch(turn: AgentTurn, run: RunProgress, event: EventOf<"workflow_research">) {
  useWorkflowRunStore.getState().research(event.workflowId, {
    callId: event.callId,
    nodeId: event.nodeId,
    question: event.question,
    status: event.status,
  }, turn.chatId);
  if (event.status === "running") {
    setRunLabel(turn, run, "Researching…");
    turn.activity.append(`↳ Research: ${event.question}`, "update");
  } else {
    turn.activity.append(event.status === "done" ? "↳ Research answered." : "↳ Research failed; the step goes on without it.", "update");
  }
  turn.activity.flush();
}

/** Each agent workflow step owns its own activity and response pair. */
function startAgentStep(turn: AgentTurn, event: EventOf<"workflow_step">, label: string) {
  const stepKey = `${event.workflowId}:${event.nodeId}:${event.attempt}`;
  const previous = turn.state.activeWorkflowAgentStep;
  if (previous && previous !== stepKey) {
    turn.state.responseStream?.startSegment();
    turn.activity.startMessage();
    turn.state.delegatedSubagentIds = new Set();
    turn.ui.setSubagents([]);
  }
  turn.state.activeWorkflowAgentStep = stepKey;
  turn.activity.report(`▶ ${label}`);
}

function onStep(turn: AgentTurn, run: RunProgress, event: EventOf<"workflow_step">) {
  useWorkflowRunStore.getState().step(event.workflowId, event, turn.chatId);
  const name = event.name ?? event.nodeId;
  const label = `${name}${event.attempt > 1 ? ` (attempt ${event.attempt})` : ""}`;
  if (event.status === "running") {
    run.step = label;
    setRunLabel(turn, run, "Working…");
    if (run.stepTypes[event.nodeId] === "agent") startAgentStep(turn, event, label);
  } else if (event.status === "waiting") {
    setRunLabel(turn, run, "Waiting for your permission…");
  } else if (event.status === "failed") {
    turn.activity.report(`✗ ${name} failed${event.message ? `: ${event.message}` : ""}`);
  }
}

/** A new activity card starts once per newly delegated subagent; its later events stay in that card. */
function onSubagent(turn: AgentTurn, _run: RunProgress, event: EventOf<"subagent">) {
  const incoming = readIncomingSubagent(event.subagent);
  if (!incoming) return;
  const delegated = turn.state.delegatedSubagentIds;
  if (!delegated.has(incoming.id)) {
    if (delegated.size > 0) turn.activity.startMessage();
    delegated.add(incoming.id);
  }
  turn.ui.setSubagents((prev) => mergeSubagent(prev, incoming));
}

/** A request start or estimate updates the chat's indicator; a compaction start or finish is a
 * line in a transient console message of its run, never saved with the chat. */
function onContextObservation(turn: AgentTurn, _run: RunProgress, { observation }: EventOf<"context_observation">) {
  const visibility = turn.state.visibility;
  if (observation.type !== "compaction") {
    if (applyRequestObservation(visibility, observation)) turn.ui.setContextEstimate(visibility.estimate);
    return;
  }
  const line = lifecycleLine(visibility, observation);
  if (!line) return;
  const key = observation.identity.runId ?? observation.identity.sessionId;
  const card = visibility.cards.get(key);
  const at = Date.now();
  if (!card) {
    const messageId = `context_${crypto.randomUUID()}`;
    visibility.cards.set(key, { messageId, lines: [line] });
    turn.addMessage({
      id: messageId, role: "console", content: `${line}\n`, timestamp: new Date(at).toISOString(), phase: "activity", transient: true,
      activityEntries: [{ content: line, kind: "update", at }],
    });
    return;
  }
  card.lines.push(line);
  turn.updateMessage(card.messageId, `${card.lines.join("\n")}\n`, card.lines.map((content) => ({ content, kind: "update" as const, at })));
}

function onSupervisor(turn: AgentTurn, _run: RunProgress, event: EventOf<"supervisor">) {
  turn.activity.report(`Supervisor: ${event.verdict}`);
  turn.addMessage({
    id: `supervisor_${crypto.randomUUID()}`, role: "system", phase: "supervisor",
    content: supervisorMessageText(event), timestamp: new Date().toISOString(),
  });
  // The run's next words start a new response segment after the supervisor's message.
  turn.state.responseStream?.startSegment();
  turn.activity.startMessage();
}

/** A guide handed to the model: a folded item in the chat that opens to the text it received. */
function onApproachGuide(turn: AgentTurn, _run: RunProgress, event: EventOf<"approach_guide">) {
  const guide = { id: event.id, version: event.version, trigger: event.trigger, detail: event.detail, ...(event.withheld ? { withheld: event.withheld } : {}) };
  turn.activity.report(guideTitle(guide));
  turn.addMessage({
    id: `guide_${crypto.randomUUID()}`, role: "system", phase: "guide", guide,
    content: guideMessageText(event), timestamp: new Date().toISOString(),
  });
  turn.state.responseStream?.startSegment();
  turn.activity.startMessage();
}

const handlers: Handlers = {
  supervisor: onSupervisor,
  steer_delivered: (turn, _run, event) => steerDelivered(turn, event.text),
  wait: (turn, _run, { phase, wait }) => turn.ui.setWaits((waits) => applyWait(waits, phase, wait)),
  approach_guide: onApproachGuide,
  context_observation: onContextObservation,
  command_output: (turn, _run, event) => {
    turn.activity.append(event.content, "tool");
    turn.activity.scheduleFlush();
  },
  command_complete: () => scheduleTreeRefresh(),
  files_changed: (turn, run, event) => {
    event.paths.forEach((changed) => run.changed.add(changed));
    turn.chat.setModifiedFiles([...turn.state.modifiedFiles, ...event.paths]);
    scheduleTreeRefresh();
  },
  log: onLog,
  usage: (turn, _run, event) => turn.ui.setRunUsage(event.usage),
  token: (turn, run, event) => {
    setRunLabel(turn, run, "Generating response…");
    turn.state.responseStream?.append(event.content, event.messageId);
    scheduleResponseFlush(turn.state);
  },
  plan: (turn, run, { todos, step }) => {
    if (step) {
      turn.ui.setStepPlans((plans) => mergeStepPlan(plans, step, todos));
      return;
    }
    run.todos = todos;
    turn.ui.setPlan(todos);
  },
  progress: (turn, _run, event) => turn.activity.report(event.content),
  workflow_checkpoint: (turn, run, event) => {
    turn.state.lastWorkflowState = event.state;
    turn.chat.setWorkflowCheckpoint(event.state);
    run.onCheckpoint?.(event.state);
  },
  workflow_research: onResearch,
  workflow_boundary: (turn, run, event) => {
    if (event.status === "checking") setRunLabel(turn, run, "Checking whether to switch flows…");
  },
  workflow_step: onStep,
  subagent: onSubagent,
};

/** Shows one run's events in its chat as they arrive, whichever chat is shown. */
export function runEventHandler(turn: AgentTurn, run: RunProgress) {
  return (event: CommonEvent) => {
    // A closed chat's run was cancelled with it: what still arrives goes nowhere.
    if (turn.state.disposed) return;
    // Any host event is a sign of life for the workflow's "no activity" notice.
    useWorkflowRunStore.getState().touchRunning(turn.chatId);
    (handlers[event.kind] as (turn: AgentTurn, run: RunProgress, event: CommonEvent) => void)(turn, run, event);
  };
}
