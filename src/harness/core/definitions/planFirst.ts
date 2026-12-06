// definitions/planFirst.ts — a chat run plans the whole request before it changes a second file.
//
// One-file fixes need no plan. Once a run without a task list goes on to change a second file, its
// work spans several steps, so that edit is refused once with the planning rule: write the plan for
// the whole request (subtasks, decisions, outside hand-offs; see planItems.ts), then edit again.
// The refusal comes once per run, so a run that still edits without a list is not stopped twice.
//
// Why: the 2026-12-05 exxora run worked from three vague items, made a few edits per turn and never
// knew how much of "Phase 0" was left.

import type { HostToolHandler } from "../CoreHarness";
import { openItems, type Todo } from "./planItems";

const EDIT_TOOLS = ["write_file", "edit_file"] as const;

export const PLAN_FIRST = "Not changed yet: this request spans more than one file, so plan it first. Call 'update_todos' with the plan for the whole request: every part broken into subtasks small enough to finish and check in one go (one change, the files it touches, done_when saying how you check it), choices you make yourself as kind 'decision' with the option you take in note, and anything only people or systems outside this workspace can do as kind 'outside'. Then make this change again and work through the plan item by item.";

/** Wraps the run's file-changing tools so the second file it changes waits for a plan. `list` reads the
 * chat's task list: a plan is one with open items, or one this run wrote (a finished plan from an
 * earlier request is not a plan for this one). */
export function withPlanFirst(handlers: Record<string, HostToolHandler>, list: () => Todo[]): void {
  const earlier = list();
  const hasPlan = () => {
    const todos = list();
    return openItems(todos).length > 0 || (todos !== earlier && todos.length > 0);
  };
  const changed = new Set<string>();
  let refused = false;
  for (const name of EDIT_TOOLS) {
    const handler = handlers[name];
    if (!handler) continue;
    handlers[name] = async (args, ...rest) => {
      const path = String((args as { path?: unknown } | undefined)?.path ?? "");
      if (!refused && path && changed.size > 0 && !changed.has(path) && !hasPlan()) {
        refused = true;
        return { ok: false, error: PLAN_FIRST };
      }
      const outcome = await handler(args, ...rest);
      if (outcome.ok && path) changed.add(path);
      return outcome;
    };
  }
}
