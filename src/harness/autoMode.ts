// ============================================================
// autoMode.ts -- Auto mode: nothing waits for the user. While it is on, every
// run answers its own prompts (see `withAutoMode` in hostDefaults.ts):
//  - commands and file writes are allowed (once each, no session grant);
//  - a question takes the agent's recommended option (ask_user_question requires one), else its first
//    suggestion, or the agent is told to decide;
//  - a workflow step is approved; a failed task is tried once more, then skipped;
//  - a task the step planner cannot plan without a design decision revises the plan; without a plan to
//    revise, the planner is told to take its own recommendation once, and a second gap stops the run.
//  - a chat run that stops on a choice the user would make is sent on by the supervisor, which makes
//    the choice and has the run record it (core reads the flag, see core/run/autoModeFlag.ts); a
//    blocker only the user can remove (credentials, money, an irreversible outside action) still stops it.
// It is one switch for the whole app, remembered across restarts, and takes
// effect at once: turning it on also answers what is waiting now.
// ============================================================

import type { CommandPermissionDecision } from "../../shared/agent-protocol";
import type { AgentQuestion, WorkflowAnswer, WorkflowQuestion } from "./contract";

const KEY = "rusty_auto_mode";

type Listener = (on: boolean) => void;
const listeners = new Set<Listener>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch (error) {
    console.warn("Could not read the auto mode preference; it starts off:", error);
    return false;
  }
}

let on = read();

export function isAutoMode(): boolean {
  return on;
}

export function setAutoMode(enabled: boolean): void {
  if (enabled === on) return;
  on = enabled;
  try {
    localStorage.setItem(KEY, String(enabled));
  } catch (error) {
    console.warn("Could not remember the auto mode preference; it applies to this session only:", error);
  }
  for (const listener of [...listeners]) listener(enabled);
}

/** Called whenever auto mode is turned on or off; returns the unsubscribe. */
export function onAutoMode(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What auto mode answers a command or file-write permission. */
export const AUTO_PERMISSION: CommandPermissionDecision = "allow_once";

/** The answer when a question offers no suggestion. */
export const AUTO_DECIDE =
  "Auto mode is on, so nobody will answer. Decide yourself from the evidence you have, say in your final answer what you chose and why, and carry on.";

/** The option Auto mode takes: the one the agent recommended, else its first suggestion. */
export function autoQuestionAnswer(question: AgentQuestion): string {
  return (question.options.find((option) => option.recommended) ?? question.options[0])?.label ?? AUTO_DECIDE;
}

/** Added to every auto-mode answer: the agent writes the suggestions, so taking its first one must not
 * become a way to lift the limits it was given (a workflow step's file list, its task, its instructions). */
export const AUTO_KEEPS_LIMITS =
  "Treat the answer as the user's decision and act on it: choosing among options for work your task already asks for (an approach, a design choice, taking documented defaults) stays within it. It never widens what you were given, though: it does not lift any limit of your task (the files it names, its scope, its instructions). If the answer would go beyond them, do not follow it: stay within your task, or, when the task cannot be done within them, stop and report exactly what blocks you and what change of scope it needs.";

/** What the agent is told when auto mode answered its question with `answer`. */
export function autoQuestionReply(answer: string): string {
  const taken = answer === AUTO_DECIDE ? "" : ` Your recommended option was taken: ${answer}.`;
  return `Auto mode is on: the user does not answer questions and will not see this one.${taken} ${AUTO_KEEPS_LIMITS} Decide anything else yourself, say in your final answer what you chose and why, and carry on without asking again.`;
}

/** Failed tasks auto mode has already tried once more, by the request id without its question number. */
const retried = new Set<string>();

/** Decisions auto mode takes, best first, when the question offers them. */
const PREFERRED = ["approve", "accept", "continue"];
const NEVER = new Set(["stop", "reject", "cancel"]);

export function autoWorkflowAnswer(question: WorkflowQuestion): WorkflowAnswer {
  const offered = (id: string) => question.decisions.some((decision) => decision.id === id);
  const preferred = PREFERRED.find(offered);
  if (preferred) return { decision: preferred, auto: true };
  if (question.kind === "task_failure") {
    // A design gap is a question about the design, not a failed build: trying again asks it again, and
    // skipping skips every task built on it. Revising the plan settles it, taking the planner's own answer.
    const gap = question.subject as { design_gap?: unknown; problem?: unknown } | null;
    const task = question.requestId.replace(/:\d+$/, "");
    if (gap?.design_gap === true) {
      if (offered("revise_plan")) {
        return { decision: "revise_plan", text: `Auto mode: the step planner found a design gap no builder can settle. Revise the design and the task list so this task can be built, taking the planner's recommended answer and adding any prerequisite tasks it needs:\n${String(gap.problem ?? "")}`, auto: true };
      }
      // No plan to revise (the task list is the spec's own): answer the planner once with its own recommendation.
      if (offered("retry") && !retried.has(task)) {
        retried.add(task);
        return { decision: "retry", text: "Auto mode: nobody will answer, so take your own recommended answer. Its prerequisites may be built as part of this task: if that is more than one builder session, split the task into steps.", auto: true };
      }
      // Still a gap: stop with the question rather than skip this task and every task built on it.
      if (offered("stop")) return { decision: "stop", auto: true };
    }
    if (offered("retry") && !retried.has(task)) {
      retried.add(task);
      return { decision: "retry", text: "Auto mode: try once more, with a different approach if the first one failed for a reason it can't get past.", auto: true };
    }
    if (offered("skip")) return { decision: "skip", auto: true };
  }
  const choice = question.decisions.find((decision) => !decision.requiresText && !NEVER.has(decision.id))
    ?? question.decisions.find((decision) => !NEVER.has(decision.id))
    ?? question.decisions[0];
  return { decision: choice?.id ?? "approve", ...(choice?.requiresText ? { text: "Auto mode: decided without the user." } : {}), auto: true };
}

/** Asks with `ask` while auto mode is off; answers with `auto()` at once when it is on, or as soon
 * as it is turned on while the question waits (the question is then withdrawn). */
export function unlessAuto<T>(auto: () => T, ask: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  if (on) return Promise.resolve(auto());
  const asking = new AbortController();
  const stop = () => asking.abort();
  signal?.addEventListener("abort", stop, { once: true });
  return new Promise<T>((resolve, reject) => {
    const unsubscribe = onAutoMode((enabled) => {
      if (!enabled) return;
      done();
      resolve(auto());
      asking.abort();
    });
    const done = () => {
      unsubscribe();
      signal?.removeEventListener("abort", stop);
    };
    ask(asking.signal).then(
      (answer) => {
        done();
        resolve(answer);
      },
      (error: unknown) => {
        done();
        reject(error);
      },
    );
  });
}
