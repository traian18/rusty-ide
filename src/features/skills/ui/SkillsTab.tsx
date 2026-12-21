import React from "react";
import { Wand2 } from "lucide-react";
import { SkillsList } from "./SkillsList";
import { SkillEditor } from "./SkillEditor";
import { SavedToast } from "./SavedToast";
import { useSkillsTab } from "./useSkillsTab";
import { PageShell } from "../../../lib/ui";
import { GuidesPanel } from "../../approaches/ui";
import styles from "./SkillsTab.module.css";

export const SkillsTab: React.FC = () => {
  const model = useSkillsTab();

  return (
    <PageShell
      icon={<Wand2 size={18} />}
      title="Skills"
      description="A skill sets how the agent in a chat works: its instructions, tools and MCP access. Multi-step workflows and their step profiles live in Behaviors."
    >
      <div className={styles.layout}>
        <SkillsList model={model} />

        <SkillEditor model={model} />
      </div>

      <GuidesPanel />

      <SavedToast model={model} />
    </PageShell>
  );
};
