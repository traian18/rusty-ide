// Approach guides as the IDE sees them (spec 0003): the listed guides, the outcome records the
// runs leave, and the pure rules over them -- aggregation per version, the badge, hash drift and
// the version bump an edit makes.

export type GuideSource = "bundled" | "user" | "workspace" | "explicit" | "repository";

/** One guide from `approaches_list` (everything but its body). */
export interface GuideEntry {
  id: string;
  version: number;
  title: string;
  use_when: string;
  source: GuideSource;
  languages: string[];
  paths: string[];
  triggers: string[];
  priority: number;
  tokens: number;
  hash: string;
  /** Its SKILL.md; absent for a bundled guide. */
  file?: string | null;
}

export interface GuideList {
  guides: GuideEntry[];
  problems: string[];
}

export type RunOutcome = "passed" | "failed" | "stalled";

/** One line of `.rusty/metrics/approaches.jsonl`: one delivery and how its run ended. */
export interface OutcomeRecord {
  at: string;
  chat_id?: string;
  run_id: string;
  agent?: string;
  id: string;
  version: number;
  hash: string;
  trigger: string;
  model?: string | null;
  outcome: RunOutcome;
  failed_checks_after: number;
  signals_after: number;
}

export interface VersionStats {
  version: number;
  deliveries: number;
  passed: number;
  failed: number;
  stalled: number;
}

/** A guide's records grouped by version, newest version first. */
export function versionStats(records: OutcomeRecord[], id: string): VersionStats[] {
  const byVersion = new Map<number, VersionStats>();
  for (const record of records) {
    if (record.id !== id) continue;
    const stats = byVersion.get(record.version) ?? { version: record.version, deliveries: 0, passed: 0, failed: 0, stalled: 0 };
    stats.deliveries += 1;
    stats[record.outcome] += 1;
    byVersion.set(record.version, stats);
  }
  return [...byVersion.values()].sort((a, b) => b.version - a.version);
}

/** C43: failed or stalled runs recorded for the guide's current version. */
export function badgeCount(records: OutcomeRecord[], guide: Pick<GuideEntry, "id" | "version">): number {
  return records.filter((r) => r.id === guide.id && r.version === guide.version && r.outcome !== "passed").length;
}

/** True when the file's body differs from what the last delivery of this version sent:
 * it was edited outside the app without a version bump. */
export function editedOutsideApp(records: OutcomeRecord[], guide: Pick<GuideEntry, "id" | "version" | "hash">): boolean {
  const last = [...records].reverse().find((r) => r.id === guide.id && r.version === guide.version);
  return last !== undefined && last.hash !== guide.hash;
}

/** The runs a guide was delivered in, newest first. */
export function guideRuns(records: OutcomeRecord[], id: string): OutcomeRecord[] {
  return records.filter((r) => r.id === id).reverse();
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** A SKILL.md split into its front matter lines and body. */
export function splitGuideFile(text: string): { frontMatter: string; body: string } {
  const match = FRONT_MATTER.exec(text);
  return match ? { frontMatter: match[1], body: text.slice(match[0].length) } : { frontMatter: "", body: text };
}

export function guideVersion(text: string): number {
  const line = /^version:\s*(\d+)\s*$/m.exec(splitGuideFile(text).frontMatter);
  return line ? Number(line[1]) : 1;
}

/** The file with its front matter's `version` set (added when it has none). */
export function withVersion(text: string, version: number): string {
  const { frontMatter, body } = splitGuideFile(text);
  const lines = /^version:/m.test(frontMatter) ? frontMatter.replace(/^version:.*$/m, `version: ${version}`) : `${frontMatter}\nversion: ${version}`;
  return `---\n${lines}\n---\n${body}`;
}

/** The file with `version` one higher. */
export function withBumpedVersion(text: string): string {
  return withVersion(text, guideVersion(text) + 1);
}

/** What saving `edited` over `original` writes: a changed body bumps the version (C36);
 * a front-matter-only change keeps it. */
export function savedGuideText(original: string, edited: string): string {
  const bodyChanged = splitGuideFile(original).body.trim() !== splitGuideFile(edited).body.trim();
  const versionSetByHand = guideVersion(edited) !== guideVersion(original);
  return bodyChanged && !versionSetByHand ? withBumpedVersion(edited) : edited;
}
