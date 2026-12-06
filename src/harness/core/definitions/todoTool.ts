// definitions/todoTool.ts — `update_todos`: the single agent's task list.
//
// For the single agent the list belongs to the chat (keyed by `tabId`), not
// to one run, so a request that spans several messages keeps its open items:
// they are put in front of the next message's prompt (`openTodosReminder`), and
// the list is saved with the conversation (`restoreTodos` puts it back).
// The list is the plan for the whole request, with subtasks, decisions the run
// takes itself and hand-offs to people outside the workspace (planItems.ts).
// In a workflow every agent step runs in its own session, so each step (and
// each retry) keeps its own list for the length of the run.
//
// The same tool is the completion check of the single-agent profile
// (`SINGLE_AGENT_PROFILE`) and of every built-in step profile:
// rusty-core's gate calls it with no `todos`, scoped to the agent's session,
// and it fails while work or decision items (leaves; outside hand-offs never
// count) are still pending or in progress, and in a
// workflow step also while the step has made no plan. It also fails while the
// run has dropped its work: cancelled more items than it completed (models
// cancelled whole plans as "too large" or "risky" to end the turn). A model
// that calls it that way just gets the current list back.

import type { CapabilityEvent } from "../../contract";
import { isAutoMode } from "../../autoMode";
import { droppedThisRun, noteWork, openItems, outsideItems, parseTodos, renderTodos, snapshot, type Snapshot, type Todo } from "./planItems";
import type { HostToolCall, HostToolHandler } from "../CoreHarness";
// The single agent's gate also asks `update_todos` whether a request to implement changed more than documentation.
export { withImplementationCheck } from "./implementationGate";
import type { HostToolSpec } from "../SessionRecipe";

export const UPDATE_TODOS_TOOL_NAME = "update_todos";

export type { Todo, TodoKind, TodoStatus } from "./planItems";
export { renderTodos } from "./planItems";

export const UPDATE_TODOS_TOOL: HostToolSpec = {
  name: UPDATE_TODOS_TOOL_NAME,
  description: "Replace this chat's task list with the complete, updated list: your plan for the whole request. Write it before your first change: break every part of the request into subtasks small enough to finish and check in one go, each naming the files it reads or changes by their paths (e.g. 'Split parse() in src/parser.rs'), with done_when saying how you check it. A subtask goes right after its parent, one level deeper; a parent is done when its subtasks are. When an item turns out bigger than one go, add subtasks under it rather than stopping. A choice you make yourself (a value, a limit, an approach) is kind 'decision': work out the options, take the one you recommend and put it, with its values and why, in note. What only people or systems outside this workspace can do (a legal review, another team's sign-off, production settings) is kind 'outside', with note saying who has to do what: it does not hold your turn, and you name it in your final answer. Keep exactly one item in_progress while work remains, and mark an item completed only once it is actually done. Your turn cannot end while work or decision items are pending or in_progress. Cancel an item only when it turned out to be unnecessary, never because it is large, risky or slow; remove items the user no longer wants.",
  input_schema: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        description: "The whole list, in order, subtasks right after their parent. Items left out are removed.",
        items: {
          type: "object",
          properties: {
            content: { type: "string", description: "One specific, checkable requirement or step, naming the files it reads or changes by their paths." },
            status: { type: "string", enum: ["pending", "in_progress", "completed", "cancelled"] },
            level: { type: "integer", minimum: 0, maximum: 2, description: "0 for a part of the request, 1 for its subtask, 2 for a subtask's subtask. Default 0." },
            kind: { type: "string", enum: ["work", "decision", "outside"], description: "work (default): done here. decision: a choice you make, recorded in note. outside: only people or systems outside the workspace can do it; note says who and what." },
            done_when: { type: "string", description: "The check that proves it done: a test, a command, a value in a file." },
            note: { type: "string", description: "For a decision, the option taken with its values and why; for an outside item, who has to do what." },
          },
          required: ["content", "status"],
        },
      },
    },
    required: ["todos"],
  },
};

export const UPDATE_TODOS_GUIDE = "- 'update_todos': Keep this chat's task list, your plan for the whole request: send the complete list each time, subtasks right after their parent one level deeper, each item pending, in_progress, completed or cancelled (input: {\"todos\": [{\"content\": \"…\", \"status\": \"in_progress\", \"level\"?: 1, \"kind\"?: \"decision\", \"done_when\"?: \"…\", \"note\"?: \"…\"}]}).";

/** Lists by key: chat lists live for the app's lifetime, step lists for one run. */
export type TodoLists = Map<string, Todo[]>;

const chatLists: TodoLists = new Map();

export function todosFor(chatId: string): Todo[] {
  return chatLists.get(chatId) ?? [];
}

export function clearTodos(chatId: string): void {
  chatLists.delete(chatId);
}

/** Puts back a chat's list as it was saved with the conversation. */
export function restoreTodos(chatId: string, saved: unknown): Todo[] {
  const todos = saved === undefined ? [] : parseTodos(saved);
  if (typeof todos === "string" || !todos.length) {
    chatLists.delete(chatId);
    return [];
  }
  chatLists.set(chatId, todos);
  return todos;
}

/** Where a call's list lives: the chat's, or in a workflow the calling step session's. */
export interface TodoScope {
  lists: TodoLists;
  key(call?: HostToolCall): string;
  /** In a workflow: the step the list belongs to, shown with it. */
  step?(call?: HostToolCall): { key: string; name: string } | undefined;
  /** A workflow step must make a plan: the gate's check fails while it has none. */
  requiresPlan?: boolean;
}

export function chatTodoScope(chatId: string): TodoScope {
  return { lists: chatLists, key: () => chatId };
}

/** `lists` is the run's own map, so step lists end with the run. `currentStep` names the running step. */
export function stepTodoScope(lists: TodoLists, rootSessionKey: string, currentStep: () => { id: string; name: string } | undefined = () => undefined): TodoScope {
  const key = (call?: HostToolCall) => call?.sessionId ?? rootSessionKey;
  return {
    lists,
    key,
    requiresPlan: true,
    step: (call) => {
      const step = currentStep();
      return step && { key: `${step.id}:${key(call)}`, name: step.name };
    },
  };
}

/** Each list as this run first touched it. */
type Snapshots = Map<string, Snapshot>;

/** The run dropped its work rather than doing it: it cancelled more items than are completed, and two or more, or one with nothing completed. */
function droppedWork(todos: Todo[], dropped: Todo[]): boolean {
  const completed = todos.filter((todo) => todo.status === "completed").length;
  return dropped.length > completed && (dropped.length >= 2 || completed === 0);
}

function droppedReport(dropped: Todo[]): string {
  const verb = dropped.every((todo) => todo.status === "cancelled") ? "cancelled" : "cancelled or moved outside";
  return `You ${verb} ${dropped.length} task list item${dropped.length === 1 ? "" : "s"} without doing ${dropped.length === 1 ? "it" : "them"}:\n${dropped.map((todo) => `- ${todo.content}`).join("\n")}\n\nCancelled means the item turned out to be unnecessary, and outside means only people or systems outside this workspace can do it. Neither means the item is large, risky, touches many files or would take long: that work is the request. Reopen these items with 'update_todos', split any that is too big into subtasks, and continue with the first one now, in small steps, checking each. ${decidingRule()} ${AGAIN}`;
}

/** How the run settles a choice an item needs, instead of stopping on it. */
function decidingRule(): string {
  const ask = isAutoMode()
    ? "Auto mode is on, so nobody answers questions: take your recommended option yourself."
    : "Ask with 'ask_user_question' only when the user must choose, offering your worked-out options with one recommended.";
  return `When an item needs a choice (a value, a limit, an approach), work out the options from the code and docs, take the one you recommend, and record it as a 'decision' item with the choice in its note. ${ask}`;
}

const AGAIN = "Then give your complete answer again as your last message: only the last message counts as your answer, so do not shorten it to a note that the list is done.";

const NO_PLAN = `You have not written a plan for this step. Call 'update_todos' with your plan for this step (the items of your step instructions, made specific to this task), mark what you have already done as completed, and finish or cancel the rest. ${AGAIN}`;

/** What is still open, for the gate's feedback and the model's own check. */
function openItemsReport(todos: Todo[]): string {
  const open = openItems(todos);
  return `${open.length} task list item${open.length === 1 ? " is" : "s are"} not done:\n${open.map((todo) => `- [${todo.status}] ${todo.content}`).join("\n")}\n\nContinue with the first one now and keep working until each is done, marking it completed with 'update_todos'. When an item is bigger than one go, give it subtasks and do them one by one. Cancel an item only when it turned out to be unnecessary, not because it is large or risky. ${decidingRule()} ${AGAIN}`;
}

export function updateTodosTool(scope: TodoScope, onEvent: (event: CapabilityEvent<"agent_chat">) => void): HostToolHandler {
  const snapshots: Snapshots = new Map();
  /** Per list, the items this run had as work or decisions, so moving one outside counts as dropping it. */
  const workSeen = new Map<string, Set<string>>();
  return async (args, _signal, _observer, call) => {
    const key = scope.key(call);
    if (!snapshots.has(key)) snapshots.set(key, snapshot(scope.lists.get(key) ?? []));
    let seen = workSeen.get(key);
    if (!seen) {
      seen = new Set();
      noteWork(scope.lists.get(key) ?? [], seen);
      workSeen.set(key, seen);
    }
    const raw = (args as { todos?: unknown } | undefined)?.todos;
    if (raw === undefined) {
      const todos = scope.lists.get(key) ?? [];
      if (openItems(todos).length) return { ok: false, error: openItemsReport(todos) };
      if (!todos.length && scope.requiresPlan) return { ok: false, error: NO_PLAN };
      const dropped = droppedThisRun(todos, snapshots.get(key), seen);
      if (droppedWork(todos, dropped)) return { ok: false, error: droppedReport(dropped) };
      const outside = outsideItems(todos);
      const handOver = outside.length ? `\n\nName these in your final answer as left for others:\n${outside.map((todo) => `- ${todo.content}: ${todo.note}`).join("\n")}` : "";
      return { ok: true, output: todos.length ? `All items are done:\n${renderTodos(todos)}${handOver}` : "The task list is empty." };
    }
    const todos = parseTodos(raw);
    if (typeof todos === "string") return { ok: false, error: todos };
    scope.lists.set(key, todos);
    noteWork(todos, seen);
    if (todos.length > 0) onEvent({ kind: "progress", content: renderTodos(todos) });
    const step = scope.step?.(call);
    onEvent(step ? { kind: "plan", todos, step } : { kind: "plan", todos });
    const open = openItems(todos).length;
    const cancelled = todos.filter((todo) => todo.status === "cancelled").length;
    if (open) return { ok: true, output: `Task list saved: ${open} of ${todos.length} still open. Continue with the first open item.` };
    return { ok: true, output: cancelled ? `Task list saved: none open; ${todos.length - cancelled} completed, ${cancelled} cancelled.` : `Task list saved: all ${todos.length} done.` };
  };
}

/** Open items from earlier messages, put in front of the next prompt. */
export function openTodosReminder(chatId: string): string {
  const todos = todosFor(chatId);
  if (!openItems(todos).length) return "";
  return `[Your plan from earlier in this chat. Continue with its first open item and finish the open items unless the message below changes what is wanted; then update the list with 'update_todos' (remove items the message below no longer wants, split items that are too big into subtasks; do not cancel work because it is large).]\n${renderTodos(todos)}\n\n`;
}
