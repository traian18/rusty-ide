// Investigation case files (rusty-core's `investigation` tool, used by the Reverse engineer
// skill), as the Investigations page shows them. Mirrors case.json; read only.

export type CaseStatus = "open" | "paused" | "concluded";
export type Phase = "frame" | "map" | "hypothesize" | "trace" | "refute" | "model";
export type HypothesisStatus = "open" | "confirmed" | "refuted" | "dropped";
export type Stance = "supports" | "refutes" | "context";

export const PHASES: Phase[] = ["frame", "map", "hypothesize", "trace", "refute", "model"];

/** Evidence kinds that show the target running (the rest are static readings). */
const RUNTIME_KINDS = new Set(["command", "trace", "debugger", "capture", "observation"]);

export interface CaseSummary {
  id: string;
  title: string;
  status: CaseStatus;
  phase: Phase;
  updated_at: string;
}

export interface Hypothesis {
  id: string;
  statement: string;
  kind: "structure" | "behaviour";
  status: HypothesisStatus;
  note?: string;
  static_only?: boolean;
  updated_at: string;
}

export interface Evidence {
  id: string;
  kind: string;
  summary: string;
  location?: string;
  source?: string;
  detail_file?: string;
  hypotheses: string[];
  stance: Stance;
  by: string;
  at: string;
}

export interface Investigation {
  id: string;
  title: string;
  question: string;
  target: { kind: string; description: string };
  answer_criteria?: string;
  phase: Phase;
  status: CaseStatus;
  created_at: string;
  updated_at: string;
  hypotheses: Hypothesis[];
  evidence: Evidence[];
  model: { title: string; body: string }[];
  conclusion?: string;
  pause_reason?: string;
  log: { at: string; text: string }[];
}

/** One case and its folder (absolute). */
export interface LoadedCase {
  folder: string;
  case: Investigation;
}

/** A hypothesis with the evidence bearing on it, counted by stance. */
export interface HypothesisRow extends Hypothesis {
  supports: number;
  refutes: number;
  /** Whether any supporting evidence came from the target running. */
  runtime: boolean;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function hypothesisRows(investigation: Investigation): HypothesisRow[] {
  return investigation.hypotheses.map((hypothesis) => {
    const linked = investigation.evidence.filter((evidence) => evidence.hypotheses.some((id) => sameId(id, hypothesis.id)));
    const supporting = linked.filter((evidence) => evidence.stance === "supports");
    return {
      ...hypothesis,
      supports: supporting.length,
      refutes: linked.filter((evidence) => evidence.stance === "refutes").length,
      runtime: supporting.some((evidence) => RUNTIME_KINDS.has(evidence.kind)),
    };
  });
}

/** Each phase, and whether it is done, the current one, or still ahead. */
export function phaseSteps(current: Phase): { phase: Phase; state: "done" | "current" | "ahead" }[] {
  const at = PHASES.indexOf(current);
  return PHASES.map((phase, index) => ({ phase, state: index < at ? "done" : index === at ? "current" : "ahead" }));
}

/** The board's counts in one line: `3 hypotheses (1 confirmed, 2 open) · 7 evidence`. */
export function boardLine(investigation: Investigation): string {
  const counts = new Map<HypothesisStatus, number>();
  for (const hypothesis of investigation.hypotheses) counts.set(hypothesis.status, (counts.get(hypothesis.status) ?? 0) + 1);
  const parts = (["confirmed", "open", "refuted", "dropped"] as HypothesisStatus[])
    .filter((status) => counts.get(status))
    .map((status) => `${counts.get(status)} ${status}`);
  const total = investigation.hypotheses.length;
  const hypotheses = `${total} hypothes${total === 1 ? "is" : "es"}${parts.length ? ` (${parts.join(", ")})` : ""}`;
  return `${hypotheses} · ${investigation.evidence.length} evidence`;
}

/** The case's files relative to the workspace folder, to open in the editor. */
export function caseFile(id: string, file = "case.md"): string {
  return `.rusty/investigations/${id}/${file}`;
}
