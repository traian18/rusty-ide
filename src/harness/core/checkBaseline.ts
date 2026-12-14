// ============================================================
// checkBaseline.ts -- each check's last full result in this run, so the next
// result can say which of its errors are new and which were already failing
// before (and how many went away). Errors are matched by file, code and
// message, not line: an edit moves lines. A run narrowed to some tests, or
// one that failed for its environment rather than the code, is no baseline.
// ============================================================

import type { Issue } from "./checkOutput";
import type { CheckReport } from "./checkReport";

/** A check's last full result in this run. */
export interface CheckBaseline {
  passed: boolean;
  errors: Issue[];
}

const keyOf = (check: string, project: string) => `${check}\u0000${project}`;
const errorKey = (issue: Issue) => `${(issue.file ?? "").replace(/\\/g, "/")}\u0000${issue.code ?? ""}\u0000${issue.message}`;

export class CheckResults {
  private last = new Map<string, CheckBaseline>();

  record(report: CheckReport): void {
    if (report.only) return;
    const key = keyOf(report.check, report.project);
    const aboutTheCode = report.outcomes.length > 0 && report.outcomes.every((outcome) => outcome.passed || outcome.failure?.kind === "code");
    if (!aboutTheCode) {
      this.last.delete(key);
      return;
    }
    const passed = report.outcomes.every((outcome) => outcome.passed);
    const errors = report.outcomes.flatMap((outcome) => (outcome.passed ? [] : outcome.issues.filter((issue) => issue.severity === "error")));
    this.last.set(key, { passed, errors });
  }

  previous(check: string, project: string): CheckBaseline | undefined {
    return this.last.get(keyOf(check, project));
  }
}

export interface ErrorComparison {
  /** The current errors that the baseline did not have. */
  fresh: Set<Issue>;
  /** Current errors the baseline already had. */
  old: number;
  /** Baseline errors that are gone. */
  fixed: number;
}

export function compareErrors(baseline: CheckBaseline, current: readonly Issue[]): ErrorComparison {
  const before = new Map<string, number>();
  for (const issue of baseline.errors) before.set(errorKey(issue), (before.get(errorKey(issue)) ?? 0) + 1);
  const fresh = new Set<Issue>();
  let old = 0;
  for (const issue of current) {
    const left = before.get(errorKey(issue)) ?? 0;
    if (left > 0) {
      before.set(errorKey(issue), left - 1);
      old += 1;
    } else fresh.add(issue);
  }
  const fixed = [...before.values()].reduce((sum, count) => sum + count, 0);
  return { fresh, old, fixed };
}
