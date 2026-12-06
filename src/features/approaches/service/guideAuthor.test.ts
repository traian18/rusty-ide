import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { approveProposal, approvedText, lineDiff, parseProposal, runsForProposal } from "./guideAuthor";
import { chatExcerpt, guideAuthorPrompt } from "./guideAuthorPrompt";
import { guideVersion, type OutcomeRecord } from "../model";
import type { ApproachesClient } from "../client";

const original = "---\nname: debug-failing-check\ndescription: A check keeps failing\nkind: approach\nversion: 2\n---\n1. Read the error.\n2. Fix it.\n";
const record = (run: string, outcome: OutcomeRecord["outcome"]): OutcomeRecord => ({
  at: "2026-12-02T10:00:00Z", run_id: run, chat_id: `chat-${run}`, id: "debug-failing-check", version: 2, hash: "h", trigger: "signal", outcome, failed_checks_after: 3, signals_after: 1,
});

describe("guide author (T18)", () => {
  it("draws only on failed or stalled runs of the guide", () => {
    const runs = runsForProposal([record("a", "failed"), record("b", "passed"), record("c", "stalled")], "debug-failing-check");
    expect(runs.map((run) => run.run_id)).toEqual(["c", "a"]);
    const prompt = guideAuthorPrompt(original, runs.map((run) => ({ record: run, excerpt: "Request: fix the test" })));
    expect(prompt).toContain('<run id="c" outcome="stalled"');
    expect(prompt).toContain("1. Read the error.");
    expect(chatExcerpt([{ role: "user", content: "Fix the flaky test" }, { role: "system", phase: "guide", content: "[approach guide: x]" }, { role: "assistant", content: "Gave up." }]))
      .toBe("Request: Fix the flaky test\n\nGuide delivered:\n[approach guide: x]\n\nLast answer: Gave up.");
  });

  it("writes nothing before approval, and bumps the version when approved", async () => {
    const answer = JSON.stringify({ text: original.replace("2. Fix it.", "2. Reproduce it first.\n3. Fix one thing at a time."), reasons: ["run a: the model changed three things at once"], runs: ["a"] });
    const client = { writeFile: vi.fn().mockResolvedValue(undefined) } as unknown as ApproachesClient;
    const proposal = parseProposal(`Here you go:\n${answer}`, original);
    expect(proposal.changed).toBe(true);
    expect(proposal.reasons).toHaveLength(1);
    expect(client.writeFile).not.toHaveBeenCalled();

    const written = await approveProposal("/ws/.harness/skills/debug-failing-check/SKILL.md", original, proposal, client);
    expect(client.writeFile).toHaveBeenCalledTimes(1);
    expect(guideVersion(written)).toBe(3);
    expect(written).toContain("3. Fix one thing at a time.");
    // A proposal that set its own version still gets the original's next one.
    expect(guideVersion(approvedText(original, { ...proposal, text: proposal.text.replace("version: 2", "version: 9") }))).toBe(3);
  });

  it("reports an unchanged guide and rejects an answer without JSON", () => {
    expect(parseProposal(JSON.stringify({ text: original, reasons: ["the failures had other causes"] }), original).changed).toBe(false);
    expect(() => parseProposal("I would change step 2.", original)).toThrow();
  });

  it("diffs line by line", () => {
    expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
      { kind: "same", text: "a" }, { kind: "removed", text: "b" }, { kind: "added", text: "x" }, { kind: "same", text: "c" },
    ]);
  });
});
