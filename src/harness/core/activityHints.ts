// ============================================================
// activityHints.ts -- what a tool call did, said in hints the harness reads
// and the model never sees. A combined tool (apply_changes) edits files and
// runs a check in one call; its result is an error when the check fails,
// yet its edits stay. rusty-core reads the same two hints
// (`ToolHint::FilesChanged` / `CheckRan`) for its rules, monitor and journal.
// ============================================================

import type { ToolHint } from "@rusty/harness-sdk";

type WithHints = { hints?: ToolHint[] };

export function filesChangedHint(paths: string[]): ToolHint {
  return { kind: "files_changed", paths };
}

export function checkRanHint(check: string, passed: boolean, narrowed = false): ToolHint {
  return narrowed ? { kind: "check_ran", check, passed, narrowed } : { kind: "check_ran", check, passed };
}

/** The files an outcome's hints say were changed; `undefined` when they say nothing. */
export function hintedChanges(outcome: unknown): string[] | undefined {
  const hints = (outcome as WithHints | undefined)?.hints ?? [];
  const found = hints.filter((hint): hint is Extract<ToolHint, { kind: "files_changed" }> => hint.kind === "files_changed");
  return found.length > 0 ? found.flatMap((hint) => hint.paths) : undefined;
}

/** The check an outcome's hints say ran, when one did. */
export function hintedCheck(outcome: unknown): { check: string; passed: boolean; narrowed: boolean } | undefined {
  const hint = ((outcome as WithHints | undefined)?.hints ?? []).find((each): each is Extract<ToolHint, { kind: "check_ran" }> => each.kind === "check_ran");
  return hint ? { check: hint.check, passed: hint.passed, narrowed: hint.narrowed === true } : undefined;
}

/** The outcome changed files, whether or not it succeeded. */
export function keptChanges(outcome: unknown): boolean {
  return (hintedChanges(outcome)?.length ?? 0) > 0;
}
