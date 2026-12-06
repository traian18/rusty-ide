// The guide author flow (spec 0003, C34–C36): on the user's request, propose a new text for a
// guide from its failed or stalled runs, show it as a diff, and write it -- with the version
// bumped -- only when the user approves. Nothing is written before that.

import { approachesClient, type ApproachesClient } from "../client";
import { guideVersion, splitGuideFile, withVersion, type OutcomeRecord } from "../model";
import { MAX_RUNS, type RunExcerpt } from "./guideAuthorPrompt";

export interface GuideProposal {
  /** The whole proposed SKILL.md. */
  text: string;
  reasons: string[];
  /** The run ids it drew on. */
  runs: string[];
  /** False when the author found nothing in the guide to change. */
  changed: boolean;
}

/** The runs a proposal draws on: failed or stalled, newest first. */
export function runsForProposal(records: OutcomeRecord[], id: string): OutcomeRecord[] {
  return records.filter((record) => record.id === id && record.outcome !== "passed").reverse().slice(0, MAX_RUNS);
}

/** Reads the author's JSON answer; throws when it is not one. */
export function parseProposal(answer: string, original: string): GuideProposal {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The guide author did not answer with a proposal.");
  const parsed = JSON.parse(answer.slice(start, end + 1)) as { text?: unknown; reasons?: unknown; runs?: unknown };
  const text = typeof parsed.text === "string" && parsed.text.trim() ? parsed.text : original;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  const changed = splitGuideFile(text).body.trim() !== splitGuideFile(original).body.trim();
  return { text, reasons: strings(parsed.reasons), runs: strings(parsed.runs), changed };
}

/** The text an approval writes: the proposal with the original's version + 1 (C36). */
export function approvedText(original: string, proposal: GuideProposal): string {
  return withVersion(proposal.text, guideVersion(original) + 1);
}

/** Writes an approved proposal; the only write this flow makes. */
export async function approveProposal(file: string, original: string, proposal: GuideProposal, client: ApproachesClient = approachesClient): Promise<string> {
  const text = approvedText(original, proposal);
  await client.writeFile(file, text);
  return text;
}

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** A line diff of two texts (longest common subsequence), for showing a proposal. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push({ kind: "same", text: a[i] }); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { lines.push({ kind: "removed", text: a[i] }); i += 1; }
    else { lines.push({ kind: "added", text: b[j] }); j += 1; }
  }
  for (; i < a.length; i += 1) lines.push({ kind: "removed", text: a[i] });
  for (; j < b.length; j += 1) lines.push({ kind: "added", text: b[j] });
  return lines;
}

export type { RunExcerpt };
