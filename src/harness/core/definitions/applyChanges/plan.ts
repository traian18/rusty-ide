// ============================================================
// applyChanges/plan.ts -- every edit of one apply_changes call, applied in
// memory and in order before anything is written: one that does not apply
// leaves every file untouched. Also used by the risk review, which judges
// the files' new content before they are written.
// ============================================================

import type { RunHost } from "../../../contract";
import { trackEdit, type LineRange } from "./changedLines";
import { applyEdit, isDirectoryError, isNotFoundError, overwriteRefusal, resolveWriteTarget } from "../exploreTools";

/** Most edits and most files one call may change. */
export const MAX_EDITS = 50;
export const MAX_FILES = 20;

/** One file the call changes. */
export interface PlannedFile {
  /** The path as the call gave it (its first edit's). */
  path: string;
  /** Absolute path. */
  target: string;
  /** Its content before the call; `undefined` for a file the call creates. */
  previous: string | undefined;
  next: string;
  /** Edits of the call made to this file. */
  edits: number;
  /** The lines of `next` the edits changed. */
  ranges: LineRange[];
}

export type ChangePlan =
  | {
    ok: true;
    /** The files whose content changes, in the order the call first named them. */
    files: PlannedFile[];
    /** Edits that change something. */
    applied: number;
    /** Edits that were already made (the file already read as they want). */
    already: number;
  }
  | { ok: false; error: string };

interface EditInput {
  path?: unknown;
  old_string?: unknown;
  new_string?: unknown;
  replace_all?: unknown;
  content?: unknown;
  overwrite?: unknown;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The call's `edits`, or why there are none to apply. */
export function editsOf(args: unknown): EditInput[] | string {
  const edits = (args as { edits?: unknown } | undefined)?.edits;
  if (!Array.isArray(edits) || edits.length === 0) return "edits is required: a list of changes, each {path, old_string, new_string} or {path, content}.";
  if (edits.length > MAX_EDITS) return `At most ${MAX_EDITS} edits fit in one call; this one has ${edits.length}. Split them into several calls.`;
  const bad = edits.findIndex((edit) => typeof edit !== "object" || edit === null);
  return bad >= 0 ? `edits[${bad}] must be an object.` : (edits as EditInput[]);
}

/** Applies the call's edits in memory, reading each file once. */
export async function planChanges(workspaceRoot: string, host: RunHost, args: unknown, signal: AbortSignal, inputFiles?: unknown): Promise<ChangePlan> {
  const edits = editsOf(args);
  if (typeof edits === "string") return { ok: false, error: edits };
  const files = new Map<string, PlannedFile>();
  let applied = 0;
  let already = 0;
  for (const [index, edit] of edits.entries()) {
    const path = typeof edit.path === "string" ? edit.path.trim() : "";
    const label = `edits[${index}]${path ? ` (${path})` : ""}`;
    const fail = (why: string): ChangePlan => ({ ok: false, error: `Nothing was written. ${label}: ${why}` });
    if (!path) return fail("path is required.");
    const target = resolveWriteTarget(workspaceRoot, { path }, inputFiles);
    let file = files.get(target);
    if (!file) {
      if (files.size >= MAX_FILES) return fail(`at most ${MAX_FILES} files fit in one call. Split the changes into several calls.`);
      let previous: string | undefined;
      try {
        previous = await host.readFile(target, signal);
      } catch (error: unknown) {
        const why = message(error);
        if (isDirectoryError(why)) return fail("it is a directory, not a file.");
        if (!isNotFoundError(why)) return fail(why);
        previous = undefined;
      }
      file = { path, target, previous, next: previous ?? "", edits: 0, ranges: [] };
      files.set(target, file);
    }
    const exists = file.previous !== undefined || file.edits > 0;

    if (edit.content !== undefined) {
      if (typeof edit.content !== "string") return fail("content must be a string (an empty string for an empty file).");
      if (edit.old_string !== undefined) return fail("give either content (the whole file) or old_string and new_string (one change), not both.");
      // An earlier edit of this call already changed it: replacing that is what was asked.
      const refusal = file.edits === 0 ? overwriteRefusal(file.previous, { path, content: edit.content, overwrite: edit.overwrite }) : undefined;
      if (refusal) return fail(`it already has content, and content replaces all of it. To change part of it, give old_string and new_string. If a complete rewrite is intended, set overwrite to true on this edit.`);
      if (exists && file.next === edit.content) already += 1;
      else applied += 1;
      file.ranges = trackEdit(file.ranges, file.next, edit.content);
      file.next = edit.content;
      file.edits += 1;
      continue;
    }

    if (!exists) return fail("the file does not exist, so there is nothing to edit. To create it, give its content instead of old_string and new_string.");
    const outcome = applyEdit(file.next, { old_string: edit.old_string, new_string: edit.new_string, replace_all: edit.replace_all });
    if (!outcome.ok) return fail(outcome.error.replace(/use write_file/g, "give content instead"));
    if (outcome.already) already += 1;
    else applied += 1;
    file.ranges = trackEdit(file.ranges, file.next, outcome.next);
    file.next = outcome.next;
    file.edits += 1;
  }
  const changed = [...files.values()].filter((file) => file.previous !== file.next);
  return { ok: true, files: changed, applied, already };
}
