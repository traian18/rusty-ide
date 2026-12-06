import { describe, expect, it } from "vitest";
import { boardLine, caseFile, hypothesisRows, phaseSteps, type Investigation } from "./model";

const investigation: Investigation = {
  id: "2026-12-04-login",
  title: "Login",
  question: "Why does login fail?",
  target: { kind: "source", description: "server" },
  phase: "trace",
  status: "open",
  created_at: "2026-12-04T10:00:00Z",
  updated_at: "2026-12-04T11:00:00Z",
  hypotheses: [
    { id: "H1", statement: "The cookie is dropped", kind: "behaviour", status: "confirmed", updated_at: "" },
    { id: "H2", statement: "The proxy strips it", kind: "behaviour", status: "open", updated_at: "" },
  ],
  evidence: [
    { id: "E1", kind: "code", summary: "reads cookie", hypotheses: ["H1"], stance: "supports", by: "mapper-auth", at: "" },
    { id: "E2", kind: "trace", summary: "no Set-Cookie", hypotheses: ["h1", "H2"], stance: "supports", by: "lead", at: "" },
    { id: "E3", kind: "command", summary: "direct call works", hypotheses: ["H2"], stance: "refutes", by: "lead", at: "" },
  ],
  model: [],
  log: [],
};

describe("investigations model", () => {
  it("counts the evidence on each hypothesis and whether it ran", () => {
    const [h1, h2] = hypothesisRows(investigation);
    expect([h1.supports, h1.refutes, h1.runtime]).toEqual([2, 0, true]);
    expect([h2.supports, h2.refutes]).toEqual([1, 1]);
  });

  it("marks the phases before, at and after the current one", () => {
    expect(phaseSteps("trace").map((step) => step.state)).toEqual(["done", "done", "done", "current", "ahead", "ahead"]);
  });

  it("sums the board in a line and names the case file", () => {
    expect(boardLine(investigation)).toBe("2 hypotheses (1 confirmed, 1 open) · 3 evidence");
    expect(caseFile("2026-12-04-login")).toBe(".rusty/investigations/2026-12-04-login/case.md");
  });
});
