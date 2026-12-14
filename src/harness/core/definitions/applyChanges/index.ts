// ============================================================
// applyChanges/ -- "apply_changes": several edits, then the check that
// proves them, in one call. The only entry point of this folder: the
// tool's spec and guide line, its handler, the edit planner the risk review
// judges, and the paths a call names.
// ============================================================

import type { HostToolSpec } from "../../SessionRecipe";
import { CHECK_CHOICES } from "./checkChoice";
import { MAX_EDITS, MAX_FILES, editsOf } from "./plan";

export { applyChangesTool, type ApplyChangesOptions } from "./tool";
export { planChanges, type ChangePlan, type PlannedFile } from "./plan";

export const APPLY_CHANGES_TOOL: HostToolSpec = {
  name: "apply_changes",
  description:
    "Change files and check the result in one call: give every edit of one step together in `edits` (applied in order, all or nothing: if any edit does not apply, nothing is written and the result names it). Each edit either replaces one exact piece of a file's text ({path, old_string, new_string, replace_all?}: old_string must match the file exactly, including whitespace, and appear once unless replace_all) or gives a file's whole content ({path, content}: creates the file, or with overwrite: true replaces an existing one). Later edits of the same file see the earlier ones. After writing, it always runs the project's own check for the changed code (check: \"auto\" picks typecheck, else build, else lint, for each project changed; or name one). Leave it on for a change that is still half done: errors that were already there are marked, and the new ones are what your next call fixes. The result starts with APPLIED and shows the lines your edits left, numbered, so you need not read the files again. A failing check makes the call an error, but the edits are kept: the errors in the files you changed come first, each with the lines around it and marked new or already failing before this call, so fix them with another apply_changes. Each check command is shown to the user for approval.",
  input_schema: {
    type: "object",
    properties: {
      edits: {
        type: "array",
        minItems: 1,
        maxItems: MAX_EDITS,
        description: `The changes, in order: at most ${MAX_EDITS} edits in up to ${MAX_FILES} files.`,
        items: {
          type: "object",
          properties: {
            path: { type: "string", description: "The file, relative to the workspace root." },
            old_string: { type: "string", description: "The exact text to replace, copied from the file. Not with content." },
            new_string: { type: "string", description: "The text to put in its place; an empty string deletes old_string." },
            replace_all: { type: "boolean", description: "Replace every occurrence of old_string instead of requiring exactly one." },
            content: { type: "string", description: "The file's complete content: creates it, or replaces it when overwrite is true. Not with old_string." },
            overwrite: { type: "boolean", description: "With content: replace an existing file that has content." },
          },
          required: ["path"],
        },
      },
      check: {
        type: "string",
        enum: [...CHECK_CHOICES],
        description: "Which check to run after the edits. Default \"auto\": typecheck, else build, else lint, of each changed project; it runs nothing for documentation-only changes, and leaves a check that took over two minutes last time to run_check, saying so. \"test\" runs the tests: only the changed test file's, when the call changes one test file; narrow it yourself with test_name or test_file.",
      },
      test_name: { type: "string", description: "Only with check: \"test\": run only the tests whose name contains this text." },
      test_file: { type: "string", description: "Only with check: \"test\": run only the tests in this file." },
    },
    required: ["edits"],
  },
};

export const APPLY_CHANGES_GUIDE =
  "- 'apply_changes': Make all the edits of one step in a single call and get the check's verdict with them: {\"edits\": [{\"path\", \"old_string\", \"new_string\"} | {\"path\", \"content\"}], \"check\"?: \"auto\" | \"typecheck\" | \"lint\" | \"build\" | \"test\"}. All or nothing; a failing check keeps the edits and shows the errors in your files with their lines.";

/** The files an apply_changes call names, in order, once each. */
export function changedPathsOf(args: unknown): string[] {
  const edits = editsOf(args);
  if (typeof edits === "string") return [];
  const paths = edits.map((edit) => (typeof edit.path === "string" ? edit.path.trim() : "")).filter(Boolean);
  return [...new Set(paths)];
}
