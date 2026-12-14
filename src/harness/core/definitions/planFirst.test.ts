import { describe, expect, it, vi } from "vitest";

import type { HostToolHandler } from "../CoreHarness";
import { PLAN_FIRST, withPlanFirst } from "./planFirst";
import type { Todo } from "./planItems";

const signal = new AbortController().signal;

function tools(list: () => Todo[]) {
  const edit = vi.fn<HostToolHandler>().mockResolvedValue({ ok: true, output: "edited" });
  const handlers: Record<string, HostToolHandler> = { edit_file: edit, write_file: edit };
  withPlanFirst(handlers, list);
  return { handlers, edit };
}

describe("withPlanFirst", () => {
  it("lets a one-file change through and refuses the second file once while there is no plan", async () => {
    const { handlers, edit } = tools(() => []);
    expect(await handlers.edit_file({ path: "a.ts" }, signal)).toMatchObject({ ok: true });
    expect(await handlers.edit_file({ path: "a.ts" }, signal)).toMatchObject({ ok: true });
    expect(await handlers.write_file({ path: "b.ts" }, signal)).toEqual({ ok: false, error: PLAN_FIRST });
    expect(await handlers.write_file({ path: "b.ts" }, signal)).toMatchObject({ ok: true });
    expect(edit).toHaveBeenCalledTimes(3);
  });

  it("lets every change through once the run has a plan", async () => {
    let list: Todo[] = [];
    const { handlers } = tools(() => list);
    await handlers.edit_file({ path: "a.ts" }, signal);
    list = [{ content: "Change b.ts", status: "in_progress" }];
    expect(await handlers.edit_file({ path: "b.ts" }, signal)).toMatchObject({ ok: true });
  });

  it("does not take a finished plan from an earlier request as this one's", async () => {
    const done: Todo[] = [{ content: "Old work", status: "completed" }];
    const { handlers } = tools(() => done);
    await handlers.edit_file({ path: "a.ts" }, signal);
    expect(await handlers.edit_file({ path: "b.ts" }, signal)).toEqual({ ok: false, error: PLAN_FIRST });
  });

  it("counts every file an apply_changes call names, kept even when its check failed", async () => {
    const changes = vi.fn<HostToolHandler>().mockResolvedValue({ ok: false, error: "check FAILED", hints: [{ kind: "files_changed", paths: ["a.ts"] }] });
    const handlers: Record<string, HostToolHandler> = { apply_changes: changes, edit_file: vi.fn<HostToolHandler>().mockResolvedValue({ ok: true, output: "edited" }) };
    withPlanFirst(handlers, () => []);
    const two = { edits: [{ path: "a.ts" }, { path: "b.ts" }] };
    expect(await handlers.apply_changes(two, signal)).toEqual({ ok: false, error: PLAN_FIRST });
    expect(changes).not.toHaveBeenCalled();

    const fresh: Record<string, HostToolHandler> = { apply_changes: changes, edit_file: vi.fn<HostToolHandler>().mockResolvedValue({ ok: true, output: "edited" }) };
    withPlanFirst(fresh, () => []);
    await fresh.apply_changes({ edits: [{ path: "a.ts" }] }, signal);
    expect(await fresh.edit_file({ path: "a.ts" }, signal)).toMatchObject({ ok: true });
    expect(await fresh.edit_file({ path: "b.ts" }, signal)).toEqual({ ok: false, error: PLAN_FIRST });
  });
});
