import { afterEach, describe, expect, it, vi } from "vitest";

import type { HostToolCall } from "../CoreHarness";
import { chatTodoScope, clearTodos, openTodosReminder, restoreTodos, stepTodoScope, todosFor, updateTodosTool, type TodoLists } from "./todoTool";

const signal = new AbortController().signal;

describe("update_todos", () => {
  afterEach(() => {
    clearTodos("chat-1");
    clearTodos("chat-2");
  });

  it("saves the list per chat and shows it as progress", async () => {
    const onEvent = vi.fn();
    const result = await updateTodosTool(chatTodoScope("chat-1"), onEvent)({ todos: [
      { content: "Add endpoint", status: "in_progress" },
      { content: "Write tests", status: "pending" },
    ] }, signal);
    expect(result).toEqual({ ok: true, output: "Task list saved: 2 of 2 still open. Continue with the first open item." });
    expect(todosFor("chat-1")).toHaveLength(2);
    expect(todosFor("chat-2")).toEqual([]);
    expect(onEvent).toHaveBeenCalledWith({ kind: "progress", content: "▶ Add endpoint\n☐ Write tests" });
    expect(onEvent).toHaveBeenCalledWith({ kind: "plan", todos: todosFor("chat-1") });
  });

  it("rejects malformed lists and more than one in_progress item", async () => {
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    expect(await tool({ todos: "x" }, signal)).toMatchObject({ ok: false });
    expect(await tool({ todos: [{ content: "", status: "pending" }] }, signal)).toMatchObject({ ok: false });
    expect(await tool({ todos: [{ content: "a", status: "done" }] }, signal)).toMatchObject({ ok: false });
    expect(await tool({ todos: [{ content: "a", status: "in_progress" }, { content: "b", status: "in_progress" }] }, signal))
      .toEqual({ ok: false, error: "Only one item can be in_progress at a time." });
    expect(todosFor("chat-1")).toEqual([]);
  });

  it("as the completion check, fails while items are open and passes once they are done or cancelled", async () => {
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    expect(await tool({}, signal)).toEqual({ ok: true, output: "The task list is empty." });
    await tool({ todos: [{ content: "Add endpoint", status: "completed" }, { content: "Write tests", status: "pending" }] }, signal);
    const open = await tool({}, signal);
    expect(open.ok).toBe(false);
    expect(open).toMatchObject({ error: expect.stringContaining("- [pending] Write tests") });
    expect(open).not.toMatchObject({ error: expect.stringContaining("Add endpoint") });
    await tool({ todos: [{ content: "Add endpoint", status: "completed" }, { content: "Write tests", status: "cancelled" }] }, signal);
    expect(await tool(undefined, signal)).toMatchObject({ ok: true });
  });

  it("as the completion check, fails while the run cancelled more items than it completed", async () => {
    // The 2026-11-12 traces: a plan of eight items, all cancelled as "too large to patch safely", and the gate passed.
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    await tool({ todos: [
      { content: "Session revocation", status: "in_progress" },
      { content: "CSRF protection", status: "pending" },
      { content: "Remove debug logging", status: "pending" },
    ] }, signal);
    const saved = await tool({ todos: [
      { content: "Session revocation", status: "cancelled" },
      { content: "CSRF protection", status: "cancelled" },
      { content: "Remove debug logging", status: "completed" },
    ] }, signal);
    expect(saved).toEqual({ ok: true, output: "Task list saved: none open; 1 completed, 2 cancelled." });
    const dropped = await tool({}, signal);
    expect(dropped).toMatchObject({ ok: false, error: expect.stringContaining("You cancelled 2 task list items without doing them:\n- Session revocation\n- CSRF protection") });
    expect(dropped).not.toMatchObject({ error: expect.stringContaining("Remove debug logging") });

    // One unnecessary item among finished ones is fine.
    await tool({ todos: [
      { content: "Session revocation", status: "completed" },
      { content: "CSRF protection", status: "cancelled" },
      { content: "Remove debug logging", status: "completed" },
    ] }, signal);
    expect(await tool({}, signal)).toMatchObject({ ok: true });
  });

  it("does not hold items cancelled before this run against it, and refuses a whole list cancelled", async () => {
    await updateTodosTool(chatTodoScope("chat-1"), () => {})({ todos: [
      { content: "Old A", status: "cancelled" },
      { content: "Old B", status: "cancelled" },
    ] }, signal);
    const next = updateTodosTool(chatTodoScope("chat-1"), () => {});
    expect(await next({}, signal)).toMatchObject({ ok: true });
    await next({ todos: [{ content: "Old A", status: "cancelled" }, { content: "Old B", status: "cancelled" }, { content: "New", status: "cancelled" }] }, signal);
    expect(await next({}, signal)).toMatchObject({ ok: false, error: expect.stringContaining("You cancelled 1 task list item without doing it:\n- New") });
  });

  it("carries open items into the next message's prompt", async () => {
    expect(openTodosReminder("chat-1")).toBe("");
    await updateTodosTool(chatTodoScope("chat-1"), () => {})({ todos: [{ content: "Write tests", status: "pending" }] }, signal);
    expect(openTodosReminder("chat-1")).toContain("☐ Write tests");
    await updateTodosTool(chatTodoScope("chat-1"), () => {})({ todos: [{ content: "Write tests", status: "completed" }] }, signal);
    expect(openTodosReminder("chat-1")).toBe("");
  });

  it("in a workflow keeps one list per step session, which the gate's check reads", async () => {
    const lists: TodoLists = new Map();
    const tool = updateTodosTool(stepTodoScope(lists, "root"), () => {});
    const call = (sessionId: string) => ({ runId: "run", sessionId, configureExecution: async () => {} }) as HostToolCall;
    await tool({ todos: [{ content: "Task 1", status: "in_progress" }] }, signal, undefined, call("build-1"));
    expect(await tool({}, signal, undefined, call("build-1"))).toMatchObject({ ok: false });
    // A step without a plan does not pass either: every workflow step makes one.
    expect(await tool({}, signal, undefined, call("verify-1"))).toMatchObject({ ok: false, error: expect.stringContaining("not written a plan for this step") });
    await tool({ todos: [{ content: "Check C1", status: "completed" }] }, signal, undefined, call("verify-1"));
    expect(await tool({}, signal, undefined, call("verify-1"))).toMatchObject({ ok: true });
    expect(await updateTodosTool(chatTodoScope("chat-2"), () => {})({}, signal)).toEqual({ ok: true, output: "The task list is empty." });
    expect(todosFor("chat-1")).toEqual([]);
    expect([...lists.keys()]).toEqual(["build-1", "verify-1"]);
  });

  it("in a workflow tags each list with the step and session it belongs to", async () => {
    const events: unknown[] = [];
    let step: { id: string; name: string } | undefined = { id: "analyze", name: "Analyze" };
    const tool = updateTodosTool(stepTodoScope(new Map(), "root", () => step), (event) => events.push(event));
    const call = { runId: "run", sessionId: "s-1", configureExecution: async () => {} } as HostToolCall;
    await tool({ todos: [{ content: "Read the spec", status: "in_progress" }] }, signal, undefined, call);
    step = undefined;
    await tool({ todos: [{ content: "Read the spec", status: "completed" }] }, signal);
    expect(events.filter((event) => (event as { kind: string }).kind === "plan")).toEqual([
      { kind: "plan", todos: [{ content: "Read the spec", status: "in_progress" }], step: { key: "analyze:s-1", name: "Analyze" } },
      { kind: "plan", todos: [{ content: "Read the spec", status: "completed" }] },
    ]);
  });
  it("plans subtasks under their parent: the parent is done when they are, and only leaves hold the turn", async () => {
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    await tool({ todos: [
      { content: "Contract schemas in docs/api/openapi.yaml", status: "completed" },
      { content: "Attendance commands", status: "pending", level: 1, done_when: "validate_contract.py passes" },
      { content: "Timesheet commands", status: "completed", level: 1 },
    ] }, signal);
    expect(todosFor("chat-1").map((todo) => todo.status)).toEqual(["pending", "pending", "completed"]);
    expect(await tool({}, signal)).toMatchObject({ ok: false, error: expect.stringContaining("- [pending] Attendance commands") });
    expect(await tool({}, signal)).not.toMatchObject({ error: expect.stringContaining("Contract schemas") });
    await tool({ todos: [
      { content: "Contract schemas in docs/api/openapi.yaml", status: "pending" },
      { content: "Attendance commands", status: "completed", level: 1 },
      { content: "Timesheet commands", status: "completed", level: 1 },
    ] }, signal);
    expect(todosFor("chat-1")[0].status).toBe("completed");
    expect(await tool({}, signal)).toMatchObject({ ok: true });
  });

  it("records decisions with their choice, and hands outside items over without holding the turn", async () => {
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    expect(await tool({ todos: [{ content: "Pick the capacity limits", status: "completed", kind: "decision" }] }, signal))
      .toMatchObject({ ok: false, error: expect.stringContaining("has no note") });
    expect(await tool({ todos: [{ content: "Legal review", status: "pending", kind: "outside" }] }, signal))
      .toMatchObject({ ok: false, error: expect.stringContaining("no note") });
    await tool({ todos: [
      { content: "Pick the capacity limits", status: "completed", kind: "decision", note: "500 employees, 31-day calendar: the recommended option" },
      { content: "Legal review of retention", status: "pending", kind: "outside", note: "Legal signs off the 5-year retention" },
    ] }, signal);
    expect(await tool({}, signal)).toMatchObject({ ok: true, output: expect.stringContaining("- Legal review of retention: Legal signs off the 5-year retention") });
    expect(openTodosReminder("chat-1")).toBe("");
  });

  it("counts work moved outside the workspace during the run as dropped", async () => {
    const tool = updateTodosTool(chatTodoScope("chat-1"), () => {});
    await tool({ todos: [{ content: "MySQL locking spike", status: "pending" }, { content: "PDF engine spike", status: "pending" }] }, signal);
    await tool({ todos: [
      { content: "MySQL locking spike", status: "pending", kind: "outside", note: "ops" },
      { content: "PDF engine spike", status: "pending", kind: "outside", note: "someone" },
    ] }, signal);
    expect(await tool({}, signal)).toMatchObject({ ok: false, error: expect.stringContaining("You cancelled or moved outside 2 task list items") });
  });

  it("puts back a plan saved with the conversation", () => {
    expect(restoreTodos("chat-1", [{ content: "Write tests", status: "pending", level: 0 }, { content: "Unit", status: "pending", level: 1 }])).toHaveLength(2);
    expect(openTodosReminder("chat-1")).toContain("  ☐ Unit");
    expect(restoreTodos("chat-1", "garbage")).toEqual([]);
    expect(todosFor("chat-1")).toEqual([]);
  });
});
