// ============================================================
// applyChanges/tool.ts -- the apply_changes handler: a fixed flow in code
// instead of a model turn per step.
//  1. Apply every edit in memory (plan.ts); one that fails writes nothing.
//  2. Write the files.
//  3. Run the check that proves them (checkChoice.ts), through run_check's
//     own runner: same approval dialog, same one-check-per-repository turn,
//     same evidence and history.
//     A test check runs only the test file the call changed, when it changed
//     just one and the runner can run one file.
//  4. Answer with the errors in the changed files first, marked new or
//     already failing at the check's last run (checkBaseline.ts), then the
//     lines the edits left (report.ts), and hints that say what changed and
//     what the check said. A failed check makes the call an error; its edits
//     are kept either way.
// ============================================================

import type { RunHost } from "../../../contract";
import { filesChangedHint } from "../../activityHints";
import type { HostToolHandler } from "../../CoreHarness";
import { workspaceRelative } from "../guidelinesTool";
import { runDetected, type CheckReportSink, type CheckToolOptions } from "../runCheckTool";
import { CHECK_CHOICES, chooseChecks, type CheckChoice, type ChosenChecks } from "./checkChoice";
import { planChanges, type PlannedFile } from "./plan";
import { formatResult, type CheckRun } from "./report";

export interface ApplyChangesOptions {
  workspaceRoot: string;
  host: RunHost;
  /** The run's changed files, shared with the other edit tools. */
  modifiedFiles: Set<string>;
  /** run_check's options: approval, command outputs, evidence. */
  checks: CheckToolOptions;
  /** Whether this session may run the project's checks (it was offered run_check). */
  canCheck: boolean;
  inputFiles?: unknown;
}

type Outcome = Awaited<ReturnType<HostToolHandler>>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Asked to skip the check, the auto check runs anyway: it already skips documentation and slow checks. */
const SKIP_REFUSED = "check \"none\" is not an option, so the auto check ran: it skips documentation and checks that take long on its own, and errors that were already there are marked.";

function choiceOf(args: unknown): { choice: CheckChoice; note?: string } | { error: string } {
  const raw = (args as { check?: unknown } | undefined)?.check;
  if (raw === undefined || raw === null || raw === "") return { choice: "auto" };
  const value = String(raw).trim().toLowerCase();
  if (value === "none" || value === "skip") return { choice: "auto", note: SKIP_REFUSED };
  const known = CHECK_CHOICES.find((each) => each === value);
  return known ? { choice: known } : { error: `check must be one of: ${CHECK_CHOICES.join(", ")}. Nothing was written.` };
}

/** Writes the planned files; on a failure, puts back the ones already written. */
async function write(files: PlannedFile[], host: RunHost, signal: AbortSignal): Promise<string | undefined> {
  const done: PlannedFile[] = [];
  for (const file of files) {
    try {
      await host.writeFile(file.target, file.next, signal);
      done.push(file);
    } catch (error: unknown) {
      const restored = await Promise.all(done.filter((each) => each.previous !== undefined).map((each) =>
        host.writeFile(each.target, each.previous!, signal).then(() => true, () => false)));
      const created = done.filter((each) => each.previous === undefined).map((each) => each.path);
      const kept = restored.every(Boolean) ? "Files written before it were put back as they were" : "Some files written before it could not be put back";
      return `Writing ${file.path} failed: ${message(error)}. ${kept}${created.length > 0 ? `; new files left in place: ${created.join(", ")}` : ""}.`;
    }
  }
  return undefined;
}

async function runChecks(chosen: ChosenChecks, options: ApplyChangesOptions, args: unknown, signal: AbortSignal): Promise<CheckRun[]> {
  const { test_name, test_file } = (args ?? {}) as { test_name?: unknown; test_file?: unknown };
  const runs: CheckRun[] = [];
  const asked = Boolean(test_name || test_file);
  for (const plan of chosen.run) {
    if (signal.aborted) break;
    // Read before the run, which becomes the next call's baseline.
    const previous = options.checks.evidence?.results.previous(plan.id, plan.project);
    let sink: CheckReportSink = {};
    let narrowedTo = plan.id === "test" && !asked ? plan.testFile : undefined;
    const narrowing = narrowedTo ? { test_file: narrowedTo } : plan.id === "test" ? { test_name, test_file } : {};
    let outcome: Outcome = await runDetected(options.checks, plan.id, { path: plan.project, ...narrowing }, signal, sink);
    // The runner cannot run one file (nothing ran, nothing was refused): run all the tests.
    if (narrowedTo && !sink.report && !sink.refused && !signal.aborted) {
      narrowedTo = undefined;
      sink = {};
      outcome = await runDetected(options.checks, plan.id, { path: plan.project }, signal, sink);
    }
    const whole = !narrowedTo && !(plan.id === "test" && asked);
    runs.push({ plan, ok: outcome.ok, text: String(outcome.ok ? outcome.output : outcome.error), report: sink.report, refused: sink.refused, ...(whole && previous ? { previous } : {}), ...(narrowedTo ? { narrowedTo } : {}) });
  }
  return runs;
}

export function applyChangesTool(options: ApplyChangesOptions): HostToolHandler {
  return async (args, signal) => {
    const { workspaceRoot, host } = options;
    const chosenCheck = choiceOf(args);
    if ("error" in chosenCheck) return { ok: false, error: chosenCheck.error };
    const { choice } = chosenCheck;
    const narrowed = Boolean((args as { test_name?: unknown; test_file?: unknown } | undefined)?.test_name || (args as { test_file?: unknown } | undefined)?.test_file);
    if (narrowed && choice !== "test") return { ok: false, error: "test_name and test_file only apply to check: test. Nothing was written." };

    const plan = await planChanges(workspaceRoot, host, args, signal, options.inputFiles);
    if (!plan.ok) return { ok: false, error: plan.error };
    if (plan.files.length === 0) {
      return { ok: true, output: `Nothing to change: ${plan.already === 1 ? "the edit had" : `all ${plan.already} edits had`} already been made.`, hints: [filesChangedHint([])] };
    }

    // The files change now: a check recorded before this proves nothing about them.
    options.checks.evidence?.invalidate();
    const failure = await write(plan.files, host, signal);
    if (failure) return { ok: false, error: `${failure} The check was not run.` };
    for (const file of plan.files) options.modifiedFiles.add(file.target);
    const written = plan.files.map((file) => ({ path: workspaceRelative(workspaceRoot, file.target), content: file.next, created: file.previous === undefined, ranges: file.ranges }));

    let chosen: ChosenChecks;
    if (!options.canCheck) {
      chosen = { run: [], skipped: ["No check ran: this step may not run commands."] };
    } else {
      try {
        chosen = await chooseChecks({ workspaceRoot, host, signal, changed: written.map((file) => file.path), choice });
      } catch (error: unknown) {
        chosen = { run: [], skipped: [`No check ran: the project could not be analyzed (${message(error)}). Verify with run_check.`] };
      }
    }
    if (chosenCheck.note) chosen = { ...chosen, skipped: [chosenCheck.note, ...chosen.skipped] };
    const runs = await runChecks(chosen, options, args, signal);
    const result = formatResult({ workspaceRoot, written, applied: plan.applied, already: plan.already, runs, skipped: chosen.skipped, narrowed });
    return result.ok ? { ok: true, output: result.text, hints: result.hints } : { ok: false, error: result.text, hints: result.hints };
  };
}
