// definitions/planItems.ts — what one item of the task list is, and what the list as a whole says.
//
// The list is the run's plan for the whole request, written before the first change: every part of
// the request broken into subtasks small enough to finish and check in one go. It stays a flat list
// so every view and the goal loop read it as before; structure rides on optional fields:
//  - `level` 0-2: an item at a deeper level than the one before it is that item's subtask. A parent
//    with subtasks is done when they are: its status is derived from theirs, and only leaves count.
//  - `kind`: "work" (the default) is done here; "decision" is a choice the run makes itself, taking
//    its recommended option, and records in `note`; "outside" is what only people or systems outside
//    the workspace can do (a legal review, another team's sign-off): `note` says who and what, and it
//    never holds the run, which names it in its final answer.
//  - `done_when`: the check that proves the item done.
//
// Why: the 2026-12-05 exxora run planned "Complete actionable contract schemas" as one item, made five
// edits per turn, and ended each turn "not complete", waiting on product values and outside reviews.

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled";
export type TodoKind = "work" | "decision" | "outside";

export interface Todo {
  content: string;
  status: TodoStatus;
  /** Subtask depth, 0-2; absent means 0. */
  level?: number;
  /** Absent means "work". */
  kind?: TodoKind;
  /** The check that proves it done. */
  done_when?: string;
  /** A decision's choice and why; for an outside item, who has to do what. */
  note?: string;
}

export const STATUSES: readonly TodoStatus[] = ["pending", "in_progress", "completed", "cancelled"];
export const KINDS: readonly TodoKind[] = ["work", "decision", "outside"];
const MAX_LEVEL = 2;
const MARKS: Record<TodoStatus, string> = { pending: "☐", in_progress: "▶", completed: "☑", cancelled: "✕" };

const levelOf = (todo: Todo) => todo.level ?? 0;
export const kindOf = (todo: Todo): TodoKind => todo.kind ?? "work";

/** Whether item `index` has subtasks: the next item sits deeper. */
export function hasSubtasks(todos: Todo[], index: number): boolean {
  return index + 1 < todos.length && levelOf(todos[index + 1]) > levelOf(todos[index]);
}

/** The subtasks under item `index`, at every depth. */
function subtasksOf(todos: Todo[], index: number): Todo[] {
  const level = levelOf(todos[index]);
  const children: Todo[] = [];
  for (let next = index + 1; next < todos.length && levelOf(todos[next]) > level; next += 1) children.push(todos[next]);
  return children;
}

/** The items that are work to do or to decide here: leaves, and not outside. */
export function actionable(todos: Todo[]): Todo[] {
  return todos.filter((todo, index) => !hasSubtasks(todos, index) && kindOf(todo) !== "outside");
}

export function isOpen(todo: Todo): boolean {
  return todo.status === "pending" || todo.status === "in_progress";
}

/** Leaves still to do here (outside items and parents excluded). */
export function openItems(todos: Todo[]): Todo[] {
  return actionable(todos).filter(isOpen);
}

export function outsideItems(todos: Todo[]): Todo[] {
  return todos.filter((todo, index) => !hasSubtasks(todos, index) && kindOf(todo) === "outside");
}

/** A parent's status, from its subtasks: done once none is open, working while one is. */
function derivedStatus(children: Todo[]): TodoStatus {
  const leaves = children.filter((child) => kindOf(child) !== "outside");
  if (leaves.some((child) => child.status === "in_progress")) return "in_progress";
  if (leaves.some(isOpen)) return "pending";
  if (leaves.length && leaves.every((child) => child.status === "cancelled")) return "cancelled";
  return "completed";
}

/** Parents take their subtasks' status, so a list never says a part is done while its subtasks are not. */
export function withDerivedParents(todos: Todo[]): Todo[] {
  return todos.map((todo, index) => (hasSubtasks(todos, index) ? { ...todo, status: derivedStatus(subtasksOf(todos, index)) } : todo));
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** The list the model sent, checked and with its parents' statuses derived; or what is wrong with it. */
export function parseTodos(value: unknown): Todo[] | string {
  if (!Array.isArray(value)) return "'todos' must be an array of {content, status} items.";
  const todos: Todo[] = [];
  for (const [index, item] of value.entries()) {
    const content = text(item?.content) ?? "";
    const status = item?.status;
    if (!content) return `Item ${index + 1} has no content.`;
    if (!STATUSES.includes(status)) return `Item ${index + 1} has status ${JSON.stringify(status)}; use one of ${STATUSES.join(", ")}.`;
    const kind = item?.kind ?? "work";
    if (!KINDS.includes(kind)) return `Item ${index + 1} has kind ${JSON.stringify(kind)}; use one of ${KINDS.join(", ")}.`;
    const rawLevel = item?.level ?? 0;
    if (!Number.isInteger(rawLevel) || rawLevel < 0 || rawLevel > MAX_LEVEL) return `Item ${index + 1} has level ${JSON.stringify(rawLevel)}; use 0, 1 or 2.`;
    const previous = todos.at(-1);
    const level = Math.min(rawLevel, previous ? levelOf(previous) + 1 : 0);
    const note = text(item?.note);
    if (kind === "outside" && !note) return `Item ${index + 1} is outside the workspace but has no note: say who has to do what, so the final answer can hand it over.`;
    const doneWhen = text(item?.done_when);
    todos.push({ content, status, ...(level ? { level } : {}), ...(kind !== "work" ? { kind } : {}), ...(doneWhen ? { done_when: doneWhen } : {}), ...(note ? { note } : {}) });
  }
  const derived = withDerivedParents(todos);
  if (actionable(derived).filter((todo) => todo.status === "in_progress").length > 1) {
    return "Only one item can be in_progress at a time.";
  }
  const undecided = derived.find((todo) => kindOf(todo) === "decision" && todo.status === "completed" && !todo.note);
  if (undecided) return `The decision "${undecided.content}" is completed but has no note: put the option you took, with its values and why, in its note.`;
  return derived;
}

/** Every item, by text, with its status and kind when the run first saw the list. */
export type Snapshot = Map<string, { status: TodoStatus; kind: TodoKind }>;

export function snapshot(todos: Todo[]): Snapshot {
  return new Map(todos.map((todo) => [todo.content, { status: todo.status, kind: kindOf(todo) }]));
}

/** Items this run dropped: cancelled since it first saw the list, or moved outside the workspace after
 * this run had them as work (`workSeen`: every item text it saw as work or a decision). */
export function droppedThisRun(todos: Todo[], before: Snapshot | undefined, workSeen: ReadonlySet<string> = new Set()): Todo[] {
  return todos.filter((todo, index) => {
    if (hasSubtasks(todos, index)) return false;
    if (todo.status === "cancelled") return before?.get(todo.content)?.status !== "cancelled";
    return kindOf(todo) === "outside" && workSeen.has(todo.content);
  });
}

/** Adds the list's work and decision items to `workSeen`. */
export function noteWork(todos: Todo[], workSeen: Set<string>): void {
  for (const todo of todos) if (kindOf(todo) !== "outside") workSeen.add(todo.content);
}

/** One line per item, indented by level, with its kind, check and note. */
export function renderTodos(todos: Todo[]): string {
  return todos
    .map((todo) => {
      const kind = kindOf(todo) === "work" ? "" : ` [${kindOf(todo)}]`;
      const check = todo.done_when ? ` (done when: ${todo.done_when})` : "";
      const note = todo.note ? ` — ${todo.note}` : "";
      return `${"  ".repeat(levelOf(todo))}${MARKS[todo.status]}${kind} ${todo.content}${check}${note}`;
    })
    .join("\n");
}
