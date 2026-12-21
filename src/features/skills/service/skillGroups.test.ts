import { describe, expect, it } from "vitest";
import type { Skill } from "../../../store";
import { BUILT_IN_SKILLS } from "./skillDefinitions";
import { groupSkills } from "./skillGroups";

const custom = { ...BUILT_IN_SKILLS[0], id: "skill_mine", name: "mine", isBuiltIn: false } as Skill;

describe("groupSkills", () => {
  it("splits built-ins into ways of working and specialists, the person's own last", () => {
    const groups = groupSkills([...BUILT_IN_SKILLS, custom]);
    expect(groups.map((group) => [group.id, group.skills.map((skill) => skill.name)])).toEqual([
      ["working", ["build", "plan", "grind-me", "task-auditor"]],
      ["specialist", ["workflow-author", "reverse-engineer", "guidelines"]],
      ["custom", ["mine"]],
    ]);
  });

  it("never lists internal skills and leaves out empty groups", () => {
    const groups = groupSkills(BUILT_IN_SKILLS);
    expect(groups.map((group) => group.id)).toEqual(["working", "specialist"]);
    expect(groups.flatMap((group) => group.skills).some((skill) => skill.isInternal)).toBe(false);
  });
});
