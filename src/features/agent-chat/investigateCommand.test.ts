import { describe, expect, it } from "vitest";
import { investigateMessage, investigateQuestion, isInvestigateCommand } from "./investigateCommand";
import { BUILT_IN_SKILLS, BUILT_IN_SKILL_IDS } from "../skills";
import { skillExecutionPolicy } from "../../harness/core/skillExecutionPolicy";

describe("/investigate", () => {
  it("is recognised only as its own word at the start", () => {
    expect(isInvestigateCommand("/investigate what does the updater send?")).toBe(true);
    expect(isInvestigateCommand("  /Investigate x")).toBe(true);
    expect(isInvestigateCommand("/investigate")).toBe(true);
    expect(isInvestigateCommand("/investigated x")).toBe(false);
    expect(isInvestigateCommand("please /investigate x")).toBe(false);
  });

  it("keeps the question and asks for the case file", () => {
    expect(investigateQuestion("/investigate   why does login hang?  ")).toBe("why does login hang?");
    expect(investigateQuestion("/investigate")).toBe("");
    const message = investigateMessage("why does login hang?");
    expect(message.startsWith("Investigate: why does login hang?")).toBe(true);
    expect(message).toContain("case file");
  });

  it("runs under a skill that grants the case file and running commands", () => {
    const skill = BUILT_IN_SKILLS.find((candidate) => candidate.id === BUILT_IN_SKILL_IDS.REVERSE_ENGINEER);
    expect(skill?.systemPrompt).toContain("op \"conclude\"");
    const policy = skillExecutionPolicy(skill, "execute");
    // Core lets run_command through only with write_file and web_search granted too.
    for (const tool of ["investigation", "run_command", "write_file", "web_search", "read_file"]) {
      expect(policy.enabled_tools).toContain(tool);
    }
  });
});
