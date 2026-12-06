// Investigations: the case files the Reverse engineer skill keeps in .rusty/investigations, read
// for the Investigations page. Views are in ./ui.

export {
  PHASES,
  boardLine,
  caseFile,
  hypothesisRows,
  phaseSteps,
  type CaseStatus,
  type CaseSummary,
  type Evidence,
  type Hypothesis,
  type HypothesisRow,
  type Investigation,
  type LoadedCase,
  type Phase,
} from "./model";
export { investigationsClient, type InvestigationsClient } from "./client";
