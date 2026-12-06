import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { convertSkillToGuide, createGuide, guideFromSkill, guideId } from "./convertSkill";
import { guideVersion, splitGuideFile } from "../model";
import type { ApproachesClient } from "../client";

function fakeClient(existing: string[] = []) {
  const files = new Map(existing.map((path) => [path, "x"]));
  const client = {
    readFile: vi.fn(async (path: string) => {
      if (!files.has(path)) throw new Error("File not found on physical disk");
      return files.get(path)!;
    }),
    writeFile: vi.fn(async (path: string, content: string) => { files.set(path, content); }),
  } as unknown as ApproachesClient;
  return { client, files };
}

const skill = { name: "Careful Refactorer", description: "Refactor long methods without changing behavior", systemPrompt: "You refactor in small steps.\nRun the tests after each step." };

describe("converting a skill into a guide (T19)", () => {
  it("writes kind: approach with the skill's name, description and prompt", async () => {
    const { client, files } = fakeClient();
    const result = await convertSkillToGuide("/ws/", skill, client);
    expect(result).toEqual({ id: "careful-refactorer", file: "/ws/.rusty/skills/careful-refactorer/SKILL.md" });
    const text = files.get(result.file)!;
    const { frontMatter, body } = splitGuideFile(text);
    expect(frontMatter).toContain("name: careful-refactorer");
    expect(frontMatter).toContain("kind: approach");
    expect(frontMatter).toContain("title: Careful Refactorer");
    expect(frontMatter).toContain("description: Refactor long methods without changing behavior");
    expect(guideVersion(text)).toBe(1);
    expect(body.trim()).toBe(skill.systemPrompt);
    // The skill itself is untouched: the conversion only writes the guide file.
    expect(client.writeFile).toHaveBeenCalledTimes(1);
  });

  it("never overwrites an existing guide folder", async () => {
    const { client } = fakeClient(["/ws/.rusty/skills/careful-refactorer/SKILL.md"]);
    expect((await convertSkillToGuide("/ws", skill, client)).id).toBe("careful-refactorer-2");
    const fresh = fakeClient(["/ws/.rusty/skills/new-guide/SKILL.md"]);
    expect((await createGuide("/ws", fresh.client)).id).toBe("new-guide-2");
  });

  it("makes a valid id and quotes descriptions YAML would misread", () => {
    expect(guideId("  Debug: Flaky Tests!! ")).toBe("debug-flaky-tests");
    expect(guideId("???")).toBe("guide");
    expect(guideFromSkill({ name: "X", description: "key: value # not a comment", systemPrompt: "Body" })).toContain('description: "key: value # not a comment"');
  });
});
