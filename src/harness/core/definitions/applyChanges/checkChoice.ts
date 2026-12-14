// ============================================================
// applyChanges/checkChoice.ts -- which check apply_changes runs after its
// edits, and for which projects. "auto" runs, for each project a changed
// source file belongs to, the cheapest check that proves the code still
// builds: typecheck, else build, else lint. Tests run only when asked for,
// and then only the test file the call changed, when it changed just one.
// A check that took long last time is left to run_check (background), so
// an edit never waits minutes by surprise. There is no "none": models that
// could skip the check skipped it on every call and found their errors many
// turns later (exxora runs, 13-14 Dec 2026).
// ============================================================

import type { RunHost } from "../../../contract";
import { formatDuration, lastDuration } from "../../checkHistory";
import { analyzeProject, type CheckId, type Project } from "../../projectInfo";
import { scanProject } from "../../projectScan";

export const CHECK_CHOICES = ["auto", "typecheck", "lint", "build", "test"] as const;
export type CheckChoice = (typeof CHECK_CHOICES)[number];

/** The checks "auto" tries, cheapest proof first. */
const AUTO_ORDER: CheckId[] = ["typecheck", "build", "lint"];
/** An automatic check that took longer than this last time is not started. */
export const AUTO_CHECK_MAX_MS = 2 * 60_000;
/** Most projects one call checks. */
const MAX_PROJECTS = 3;
/** Files that change no code: editing only these needs no automatic check. */
const NOT_CODE = /\.(md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|svg|ico|webp|pdf|csv|lock)$/i;

/** One check to run: its id, and the project folder `run_check` takes as `path`. */
export interface PlannedCheck {
  id: CheckId;
  project: string;
  /** For a test check: the one test file the call changed in this project, to run alone. */
  testFile?: string;
}

/** Test files of the runners run_check can narrow to one file, and of JVM projects. */
const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|_test\.go|_test\.py|(?:^|\/)test_[^/]+\.py|(?:^|\/)tests\/[^/]+\.rs|Tests?\.(?:java|kt))$/;

export interface ChosenChecks {
  run: PlannedCheck[];
  /** Why a check that might have run did not, one sentence each. */
  skipped: string[];
}

const label = (project: Project) => (project.path === "." ? "the workspace root" : project.path);

/** The deepest project `file` (workspace-relative) belongs to. */
function owner(projects: Project[], file: string): Project | undefined {
  return projects
    .filter((project) => project.path === "." || file === project.path || file.startsWith(`${project.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

export async function chooseChecks(input: {
  workspaceRoot: string;
  host: RunHost;
  signal: AbortSignal;
  /** Changed files, workspace-relative. */
  changed: string[];
  choice: CheckChoice;
}): Promise<ChosenChecks> {
  const { choice } = input;
  const files = choice === "auto" ? input.changed.filter((file) => !NOT_CODE.test(file)) : input.changed;
  if (files.length === 0) return { run: [], skipped: ["No check ran: only documentation or data files changed."] };

  const info = await analyzeProject(await scanProject(input.workspaceRoot, input.host, input.signal));
  const projects: Project[] = [];
  const outside: string[] = [];
  for (const file of files) {
    const project = owner(info.projects, file);
    if (!project) outside.push(file);
    else if (!projects.includes(project)) projects.push(project);
  }
  const skipped: string[] = [];
  if (outside.length > 0 && projects.length === 0) skipped.push(`No check ran: no project was found for ${outside.join(", ")}.`);
  if (projects.length > MAX_PROJECTS) {
    skipped.push(`Only the first ${MAX_PROJECTS} of the ${projects.length} projects changed were checked; check ${projects.slice(MAX_PROJECTS).map(label).join(", ")} with run_check.`);
  }

  const run: PlannedCheck[] = [];
  for (const project of projects.slice(0, MAX_PROJECTS)) {
    const has = (id: CheckId) => project.checks.some((check) => check.id === id);
    if (choice !== "auto") {
      const testFiles = choice === "test" ? files.filter((file) => owner(info.projects, file) === project && TEST_FILE.test(file)) : [];
      if (has(choice)) run.push({ id: choice, project: project.path, ...(testFiles.length === 1 ? { testFile: testFiles[0] } : {}) });
      else skipped.push(`No ${choice} check was detected for ${label(project)}; project_info lists the checks it has.`);
      continue;
    }
    const id = AUTO_ORDER.find(has);
    if (!id) {
      skipped.push(`No check ran for ${label(project)}: it has no typecheck, build or lint check. Verify it with run_check or run_command.`);
      continue;
    }
    const usual = lastDuration({ workspaceRoot: input.workspaceRoot, project: project.path, check: id });
    if (usual !== undefined && usual > AUTO_CHECK_MAX_MS) {
      skipped.push(`The ${id} check of ${label(project)} was not run: it took ${formatDuration(usual)} last time. Run it with run_check (background: true) when your changes are complete.`);
      continue;
    }
    run.push({ id, project: project.path });
  }
  return { run, skipped };
}
