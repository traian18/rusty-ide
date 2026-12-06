import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { approachFindTool, helperPrompt, type ApproachFindDependencies } from "./approachFindTool";

const signal = new AbortController().signal;
const guides = [
  { id: "debug-failing-check", version: 2, title: "Debug a failing check", use_when: "the same check keeps failing" },
  { id: "refactor-safely", version: 1, title: "Refactor safely", use_when: "a method is too long" },
];
const ranked = [{ id: "debug-failing-check", title: "Debug a failing check", use_when: "the same check keeps failing" }];
const texts = [{ id: "debug-failing-check", version: 2, body: "1. Reproduce.\n2. Read the error.\n3. Change one thing." }];

function deps(answer: (prompt: string) => Promise<string>, extra: Partial<ApproachFindDependencies> = {}): ApproachFindDependencies {
  return {
    workspaceRoot: "/ws",
    helper: {
      selector: { providerId: "p", modelId: "small", provider: { id: "p" } as never },
      invoker: { invoke: vi.fn((request: { systemPrompt: string }) => answer(request.systemPrompt)) },
    },
    list: async () => guides,
    rank: async () => ranked,
    texts: async () => texts,
    ...extra,
  };
}

describe("approach.find with the helper model (T16)", () => {
  it("returns the helper's ids with reasons and a condensed excerpt with a delivery hint", async () => {
    const tool = approachFindTool(deps(async () => JSON.stringify({
      matches: [{ id: "debug-failing-check", reason: "the test fails the same way" }, { id: "made-up", reason: "x" }],
      excerpt: { id: "debug-failing-check", text: "Reproduce, then change one thing." },
    })));
    const outcome = await tool({ situation: "the same test still fails after two fixes" }, signal);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const output = JSON.parse(String(outcome.output));
    expect(output.matches.map((m: { id: string }) => m.id)).toEqual(["debug-failing-check"]);
    expect(output.matches[0].reason).toBe("the test fails the same way");
    expect(output.excerpt).toMatchObject({ id: "debug-failing-check", version: 2, condensed: true });
    expect(outcome.hints).toEqual([{ kind: "approach_delivered", id: "debug-failing-check", version: 2, condensed: true }]);
  });

  it("falls back to the word ranking when the helper fails", async () => {
    const tool = approachFindTool(deps(async () => { throw new Error("overloaded"); }));
    const outcome = await tool({ situation: "the test still fails" }, signal);
    expect(outcome.ok && JSON.parse(String(outcome.output))).toMatchObject({ matches: ranked, helper: expect.stringContaining("overloaded") });
    expect(outcome.ok && outcome.hints).toBeUndefined();
  });

  it("falls back to the word ranking past the deadline", async () => {
    const tool = approachFindTool(deps(() => new Promise(() => {}), { deadlineMs: 20 }));
    const outcome = await tool({ situation: "the test still fails" }, signal);
    expect(outcome.ok && JSON.parse(String(outcome.output))).toMatchObject({ matches: ranked, helper: expect.stringContaining("too long") });
  });

  it("uses the word ranking when no helper model is set, and needs a situation", async () => {
    const tool = approachFindTool({ ...deps(async () => "{}"), helper: undefined });
    const outcome = await tool({ situation: "flaky test" }, signal);
    expect(outcome.ok && JSON.parse(String(outcome.output)).matches).toEqual(ranked);
    expect((await tool({}, signal)).ok).toBe(false);
  });

  it("shows the helper the catalog and only the guide texts it ranked", () => {
    const prompt = helperPrompt(guides, texts);
    expect(prompt).toContain("- refactor-safely: Refactor safely — use when a method is too long");
    expect(prompt).toContain('<guide id="debug-failing-check">');
    expect(prompt).not.toContain('<guide id="refactor-safely">');
  });
});
