import type { Skill } from "../../../store";
import { BUILT_IN_SKILL_IDS } from "./skillDefinitions";

/**
 * Skills shape the single agent in a chat; Behaviors (workflows and their step profiles) shape
 * multi-step runs. Within skills, the built-ins split by what they are for: a way of working
 * on any task, or a specialist for one kind of job. The person's own skills come last.
 */
export interface SkillGroup {
  id: "working" | "specialist" | "custom";
  label: string;
  description: string;
  skills: Skill[];
}

const WAYS_OF_WORKING: readonly string[] = [
  BUILT_IN_SKILL_IDS.BUILD,
  BUILT_IN_SKILL_IDS.PLAN,
  BUILT_IN_SKILL_IDS.GRIND_ME,
  BUILT_IN_SKILL_IDS.TASK_AUDITOR,
];

const SPECIALISTS: readonly string[] = [
  BUILT_IN_SKILL_IDS.WORKFLOW_AUTHOR,
  BUILT_IN_SKILL_IDS.REVERSE_ENGINEER,
  BUILT_IN_SKILL_IDS.GUIDELINES,
];

function inOrder(skills: Skill[], ids: readonly string[]): Skill[] {
  return ids.flatMap((id) => skills.filter((skill) => skill.id === id));
}

/** The selectable skills in their groups, empty groups left out. Internal skills never show. */
export function groupSkills(skills: Skill[]): SkillGroup[] {
  const visible = skills.filter((skill) => !skill.isInternal);
  const grouped = new Set([...WAYS_OF_WORKING, ...SPECIALISTS]);
  const groups: SkillGroup[] = [
    { id: "working", label: "Ways of working", description: "How the agent goes about any task.", skills: inOrder(visible, WAYS_OF_WORKING) },
    // A built-in not named above is a specialist until it is placed.
    { id: "specialist", label: "Specialists", description: "Built for one kind of job.", skills: [...inOrder(visible, SPECIALISTS), ...visible.filter((skill) => skill.isBuiltIn && !grouped.has(skill.id))] },
    { id: "custom", label: "Your skills", description: "Skills you made or generated.", skills: visible.filter((skill) => !skill.isBuiltIn && !grouped.has(skill.id)) },
  ];
  return groups.filter((group) => group.skills.length > 0);
}
