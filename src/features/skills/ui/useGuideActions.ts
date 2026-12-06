// The Skills list's guide actions (spec 0003, R12): start a new approach guide, or turn a
// prompt-style skill into one. The skill itself is kept; the Guides section shows the result.

import { useCallback } from "react";
import { useWorkspaceStore, type Skill } from "../../../store";
import { convertSkillToGuide, createGuide, notifyGuidesChanged } from "../../approaches";
import { notify } from "../../notifications";

export function useGuideActions() {
  const rootPath = useWorkspaceStore((state) => state.rootPath);

  const run = useCallback(async (action: () => Promise<{ id: string; file: string }>, done: (id: string) => string) => {
    if (!rootPath) {
      notify("No workspace", "Open a workspace first: guides are saved in its .rusty/skills folder.", "error");
      return;
    }
    try {
      const { id } = await action();
      notifyGuidesChanged(id);
      notify("Approach guide", done(id), "info");
    } catch (error) {
      notify("Approach guide", `Could not write the guide: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }, [rootPath]);

  return {
    newGuide: () => run(() => createGuide(rootPath), (id) => `Created ${id}; edit it in Approach guides below.`),
    convert: (skill: Skill) => run(
      () => convertSkillToGuide(rootPath, { name: skill.name, description: skill.description, systemPrompt: skill.systemPrompt }),
      (id) => `${skill.name} is now also the guide ${id}; the skill is kept.`,
    ),
  };
}
