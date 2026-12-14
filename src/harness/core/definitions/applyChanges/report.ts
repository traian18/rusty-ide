// ============================================================
// applyChanges/report.ts -- what apply_changes answers: whether its edits
// were kept (always, once written), then each check's verdict, set against
// the check's last full run in this session (new errors, ones already
// failing, ones fixed). A failing check leads with the errors in the files
// the call changed, each with the lines around it taken from the new
// content, so fixing it needs no read_file. Then the lines the edits left
// (changedLines.ts), and the check's own report, unchanged.
// ============================================================

import type { ToolHint } from "@rusty/harness-sdk";
import { checkRanHint, filesChangedHint } from "../../activityHints";
import { compareErrors, type CheckBaseline, type ErrorComparison } from "../../checkBaseline";
import type { CheckReport } from "../../checkReport";
import type { Issue } from "../../checkOutput";
import { describeChangedLines, type ChangedFile } from "./changedLines";
import type { PlannedCheck } from "./checkChoice";

/** Errors in changed files shown with their surrounding lines, and how many lines around each. */
const MAX_SNIPPETS = 5;
const CONTEXT_LINES = 3;

/** One check that ran (or was refused) after the edits. */
export interface CheckRun {
  plan: PlannedCheck;
  ok: boolean;
  /** The check's own text (its report, or why it could not run). */
  text: string;
  /** The parsed report, when the check ran rather than being reused or refused. */
  report?: CheckReport;
  refused?: boolean;
  /** The check's last full run in this session, when this run is comparable with it (not narrowed). */
  previous?: CheckBaseline;
  /** The one test file the run was narrowed to because the call changed it. */
  narrowedTo?: string;
}

/** A changed file: workspace-relative path, new content, and the lines the edits changed. */
export type WrittenFile = ChangedFile;

/** How this run's errors compare with the check's last full run, when there was one. */
function comparisonOf(run: CheckRun): ErrorComparison | undefined {
  if (!run.previous || !run.report) return undefined;
  const errors = run.report.outcomes.flatMap((outcome) => (outcome.passed ? [] : outcome.issues.filter((issue) => issue.severity === "error")));
  return compareErrors(run.previous, errors);
}

const normalize = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/{2,}/g, "/");

function joinPath(cwd: string, file: string): string {
  const parts: string[] = [];
  for (const part of `${cwd === "." ? "" : `${cwd}/`}${file}`.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

/** The changed file an error points at: compilers print paths relative to their own folder, or absolute. */
function fileOf(issue: Issue, cwd: string, workspaceRoot: string, written: WrittenFile[]): WrittenFile | undefined {
  if (!issue.file) return undefined;
  const raw = normalize(issue.file);
  const root = `${normalize(workspaceRoot).replace(/\/+$/, "")}/`;
  const candidate = raw.startsWith(root) ? raw.slice(root.length) : raw.startsWith("/") ? raw : joinPath(cwd, raw);
  return written.find((file) => normalize(file.path) === candidate)
    ?? written.find((file) => candidate.endsWith(`/${normalize(file.path)}`) || normalize(file.path).endsWith(`/${candidate}`));
}

function snippet(file: WrittenFile, line: number): string[] {
  const lines = file.content.split("\n");
  const from = Math.max(1, line - CONTEXT_LINES);
  const to = Math.min(lines.length, line + CONTEXT_LINES);
  const width = String(to).length;
  const out: string[] = [];
  for (let number = from; number <= to; number += 1) {
    out.push(`  ${number === line ? ">" : " "} ${String(number).padStart(width)} | ${lines[number - 1]}`);
  }
  return out;
}

/** The errors of failed checks that point into the changed files, with their lines. */
function errorsInChangedFiles(runs: CheckRun[], workspaceRoot: string, written: WrittenFile[]): { lines: string[]; inChanged: number; elsewhere: number; elsewhereNew?: number } {
  const lines: string[] = [];
  let inChanged = 0;
  let elsewhere = 0;
  let elsewhereNew: number | undefined;
  for (const run of runs) {
    const comparison = comparisonOf(run);
    const age = (issue: Issue) => (comparison ? (comparison.fresh.has(issue) ? " (new)" : " (already failing before this call)") : "");
    for (const outcome of run.report?.outcomes ?? []) {
      if (outcome.passed) continue;
      for (const issue of outcome.issues.filter((each) => each.severity === "error")) {
        const file = fileOf(issue, outcome.cwd, workspaceRoot, written);
        if (!file) {
          elsewhere += 1;
          if (comparison) elsewhereNew = (elsewhereNew ?? 0) + (comparison.fresh.has(issue) ? 1 : 0);
          continue;
        }
        inChanged += 1;
        if (inChanged > MAX_SNIPPETS) continue;
        lines.push(`${file.path}${issue.line ? `:${issue.line}` : ""}: ${issue.code ? `[${issue.code}] ` : ""}${issue.message}${age(issue)}`);
        const lineCount = file.content.split("\n").length;
        if (issue.line && issue.line >= 1 && issue.line <= lineCount) lines.push(...snippet(file, issue.line));
      }
    }
  }
  if (inChanged > MAX_SNIPPETS) lines.push(`... and ${inChanged - MAX_SNIPPETS} more errors in your files (listed below).`);
  return { lines, inChanged, elsewhere, elsewhereNew };
}

/** The verdict's comparison with the check's last full run, or "". */
function sinceLastRun(run: CheckRun): string {
  const comparison = comparisonOf(run);
  if (!comparison || !run.previous) return "";
  const last = `the last ${run.plan.id} run`;
  if (run.ok) return run.previous.passed ? "" : ` (the ${plural(run.previous.errors.length, "error")} of ${last} are fixed)`;
  const parts = [`${comparison.fresh.size} new`, `${comparison.old} already failing at ${last}`, comparison.fixed > 0 ? `${comparison.fixed} fixed since` : ""].filter(Boolean);
  return ` (errors: ${parts.join(", ")})`;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The outcome text and hints of a call whose edits were written. */
export function formatResult(input: {
  workspaceRoot: string;
  written: WrittenFile[];
  applied: number;
  already: number;
  runs: CheckRun[];
  skipped: string[];
  /** The check the call asked for ("auto" or an id), for the hint of a narrowed test run. */
  narrowed: boolean;
  /** Notes from writing (a guideline notice is added later, by its wrapper). */
}): { ok: boolean; text: string; hints: ToolHint[] } {
  const { written, runs } = input;
  const files = written.map((file) => file.path);
  const header = [
    `APPLIED ${plural(input.applied, "edit")} in ${plural(files.length, "file")} (kept): ${files.join(", ")}.`,
    input.already > 0 ? `${plural(input.already, "edit")} had already been made and changed nothing.` : "",
  ].filter(Boolean);
  const failed = runs.filter((run) => !run.ok && !run.refused);
  const sections: string[] = [];
  for (const run of runs) {
    const where = run.plan.project === "." ? "the workspace root" : run.plan.project;
    const verdict = run.refused ? "NOT RUN (the command was refused)" : run.ok ? "PASSED" : "FAILED";
    const only = run.narrowedTo ? `, only ${run.narrowedTo}, the test file you changed` : "";
    sections.push(`CHECK ${run.plan.id} (${where}${only}): ${verdict}${run.refused ? "" : sinceLastRun(run)}`);
    if (run.narrowedTo && !run.refused) sections.push("Only that file's tests ran: run all the tests with run_check before you call the work done.");
  }
  if (runs.length === 0 && input.skipped.length === 0) sections.push("CHECK: none ran. Verify the changes with run_check before you call them done.");
  sections.push(...input.skipped);

  const body: string[] = [];
  if (failed.length > 0) {
    const errors = errorsInChangedFiles(failed, input.workspaceRoot, written);
    if (errors.inChanged > 0) {
      body.push("", `Errors in the files you changed (${errors.inChanged}):`, ...errors.lines);
    }
    if (errors.elsewhere > 0) {
      const known = errors.elsewhereNew;
      body.push("", known === undefined
        ? `${plural(errors.elsewhere, "error")} in files you did not change: they may come from your change (a caller of what you changed) or were there before.`
        : `${plural(errors.elsewhere, "error")} in files you did not change: ${known} new since the last run (likely from your change, such as a caller of what you changed), ${errors.elsewhere - known} already failing before this call.`);
    }
    body.push("", "Your edits were kept. Fix what failed with another apply_changes call, which checks again.");
  }
  const view = describeChangedLines(written);
  if (view.length > 0) body.push("", ...view);
  // The checks' own reports: in full when a check failed, which is what the errors above come from.
  const reports = failed.length > 0 ? runs.filter((run) => !run.ok).map((run) => run.text) : runs.filter((run) => run.refused).map((run) => run.text);
  if (reports.length > 0) body.push("", ...reports);

  const hints: ToolHint[] = [filesChangedHint(files)];
  for (const run of runs.filter((each) => !each.refused)) hints.push(checkRanHint(run.plan.id, run.ok, input.narrowed || run.narrowedTo !== undefined));
  return { ok: failed.length === 0, text: [...header, ...sections, ...body].join("\n"), hints };
}
