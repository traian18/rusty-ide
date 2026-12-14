import { describe, expect, it } from "vitest";

import { CheckResults, compareErrors } from "./checkBaseline";
import type { CheckReport, CommandOutcome } from "./checkReport";

const outcome = (passed: boolean, kind?: "code" | "timeout", messages: string[] = []): CommandOutcome => ({
  command: "npm run typecheck", cwd: "ide", exitCode: passed ? 0 : 2, durationMs: 1, timedOut: false, cancelled: false, output: "",
  passed, ...(kind ? { failure: { kind, hint: "" } } : {}),
  issues: messages.map((message, i) => ({ severity: "error" as const, file: "src/a.ts", line: i + 1, message })),
});
const report = (outcomes: CommandOutcome[], only?: string): CheckReport => ({ check: "typecheck", project: "ide", outcomes, ...(only ? { only } : {}) });

describe("check baseline", () => {
  it("keeps a check's last full result about the code, per check and project", () => {
    const results = new CheckResults();
    results.record(report([outcome(false, "code", ["x is missing"])]));
    expect(results.previous("typecheck", "ide")).toEqual({ passed: false, errors: [expect.objectContaining({ message: "x is missing" })] });
    expect(results.previous("typecheck", "api")).toBeUndefined();
    results.record(report([outcome(true)]));
    expect(results.previous("typecheck", "ide")).toEqual({ passed: true, errors: [] });
  });

  it("ignores a narrowed run and forgets the baseline after a run that failed for its environment", () => {
    const results = new CheckResults();
    results.record(report([outcome(false, "code", ["x is missing"])]));
    results.record(report([outcome(true)], 'test_file "a.test.ts"'));
    expect(results.previous("typecheck", "ide")?.passed).toBe(false);
    results.record(report([outcome(false, "timeout")]));
    expect(results.previous("typecheck", "ide")).toBeUndefined();
  });

  it("matches errors by file, code and message, not line, counting repeats", () => {
    const baseline = { passed: false, errors: outcome(false, "code", ["x is missing", "x is missing", "y is missing"]).issues };
    const current = outcome(false, "code", ["z is missing", "x is missing"]).issues.map((issue) => ({ ...issue, line: (issue.line ?? 0) + 10 }));
    const comparison = compareErrors(baseline, current);
    expect([...comparison.fresh].map((issue) => issue.message)).toEqual(["z is missing"]);
    expect(comparison.old).toBe(1);
    expect(comparison.fixed).toBe(2);
  });
});
