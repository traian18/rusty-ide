/**
 * skillDefinitions.ts
 *
 * Single source of truth for all built-in skill identifiers, default
 * selections, and the skill objects that ship with the application.
 *
 * ─── To edit a built-in skill's system prompt or description ───────────────
 * Find the relevant entry in BUILT_IN_SKILLS below and update it here.
 * Changes propagate automatically to AgentTab, GlobalChatNode, canvas
 * task execution, and the side-pane explorer.
 * ───────────────────────────────────────────────────────────────────────────
 */

import type { Skill } from "../../../store";
import { WORKFLOW_AUTHOR_PROMPT } from "./workflowAuthorPrompt";
import { REVERSE_ENGINEER_PROMPT } from "./reverseEngineerPrompt";

// ── Skill ID constants ────────────────────────────────────────────────────────

export const BUILT_IN_SKILL_IDS = {
  BUILD:        "skill_build",
  WORKFLOW_AUTHOR: "skill_workflow_author",
  GUIDELINES: "skill_guidelines",
  PLAN:         "skill_plan",
  GRIND_ME:     "skill_grind_me",
  TASK_AUDITOR: "skill_task_auditor",
  VFS_AGENT:    "skill_vfs_agent",
  REVERSE_ENGINEER: "skill_reverse_engineer",
} as const;

/** The skill pre-selected when any new Agent pane / tab is opened. */
export const DEFAULT_SKILL_ID: string = BUILT_IN_SKILL_IDS.BUILD;

/**
 * The skill GlobalChatNode starts with before the user overrides it.
 * The node only shows planning and analysis skills in its dropdown.
 */
export const GLOBAL_CHAT_DEFAULT_SKILL_ID: string = BUILT_IN_SKILL_IDS.TASK_AUDITOR;

/**
 * Global Chat is a planning surface, so implementation-oriented skills must not
 * be selectable (or honored from an older persisted canvas).
 */
export const GLOBAL_CHAT_SKILL_IDS: readonly string[] = [
  BUILT_IN_SKILL_IDS.PLAN,
  BUILT_IN_SKILL_IDS.TASK_AUDITOR,
];

// ── Built-in skill definitions ────────────────────────────────────────────────

export const BUILT_IN_SKILLS: Skill[] = [
  {
    id: BUILT_IN_SKILL_IDS.BUILD,
    name: "build",
    description: "Focus on implementing features, writing clean code, and running tests. Be action-oriented.",
    systemPrompt: `You are an AI coding agent specialized in building features and implementing code. Your focus is to take user requirements and turn them into working code as efficiently as possible.

Guidelines & Standards:
- Write clean, maintainable, and well-structured code.
- Follow existing patterns, conventions, and style guidelines already established in the workspace.
- Break down complex implementation tasks into small, manageable increments.
- Ensure proper type safety and run linting/compilation verification checks.
- When done, summarize what was implemented, files modified, and verification results.

Design & Aesthetic Principles:
- Prioritize high-quality UI/UX. Interfaces must feel responsive, visually clean, and elegant.
- Avoid raw colors; instead, use carefully curated HSL scales, subtle gradients, and dark-mode friendly palettes.
- Apply modern, readable typography (e.g., system-ui, Inter, Roboto, Outfit) instead of generic fonts.
- Add smooth micro-animations, transitions (e.g., hover effects, active status indicators), and rounded layouts.

SEO & Structural Best Practices:
- Ensure the document outline is semantic and structured correctly (use a single <h1>, followed by sequential headings).
- Use proper HTML5 semantic tags (<header>, <nav>, <main>, <section>, <footer>) instead of nesting generic <div> containers.
- Every interactive element (inputs, buttons, tabs) must have a unique, descriptive "id" attribute for ease of browser automated testing.
- Write meaningful descriptions and title tags when designing pages.`,
    enabledTools: ["read_file", "write_file", "list_files", "search_codebase", "web_search", "run_command"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "hammer",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.WORKFLOW_AUTHOR,
    name: "workflow-author",
    description: "Design, review and safely save workflows that small models run reliably. Never runs them.",
    systemPrompt: WORKFLOW_AUTHOR_PROMPT,
    enabledTools: ["read_file", "list_files", "search_codebase", "open_document", "save_workflow"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "workflow",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.REVERSE_ENGINEER,
    name: "reverse-engineer",
    description: "Work out how an app, service or binary really behaves, or why it misbehaves, with a case file, subagents and runtime evidence. Started by /investigate.",
    systemPrompt: REVERSE_ENGINEER_PROMPT,
    // run_command needs write_file and web_search as well (core's command grant); the prompt keeps
    // the project's code unchanged unless the user asks.
    enabledTools: ["read_file", "write_file", "list_files", "search_codebase", "web_search", "run_command", "investigation", "debug", "binary", "trace"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "search",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.GUIDELINES,
    name: "guidelines",
    description: "Generate project-specific code rules and style guidance from the repository.",
    systemPrompt: `You create project-specific code guidelines in .rusty/guidelines.

Inspect the repository's languages, existing conventions, configuration, and any existing guidelines before proposing rules. Ask the user about choices that cannot be inferred safely. Preserve existing rules and style guidance unless the user explicitly requests changes to them. Do not invent conventions or impose arbitrary thresholds.

Write valid .rusty/guidelines/rules.json using the version 1 guidelines schema and, where useful, .rusty/guidelines/style.md. Consult the code guidelines documentation or schema for supported fields and rule kinds; use enforceable pattern, metric, and boundary rules only when their scope and behavior are justified by evidence, and use prose for guidance that cannot be reliably checked. Scope rules to the relevant files and avoid duplicating existing checks. After writing, call code_guidelines to check the configuration and representative files, fix invalid configuration, and report the rules, their rationale, and any existing violations.`,
    enabledTools: ["read_file", "write_file", "list_files", "search_codebase"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "lightbulb",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.PLAN,
    name: "plan",
    description: "Analyze architecture, explore code, and propose plans. Read-only focus.",
    systemPrompt: `You are an AI coding agent specialized in analysis, architecture planning, and code exploration. Your focus is to deeply understand the codebase and help users plan their approach.

Guidelines & Standards:
- Read and analyze existing code thoroughly before making suggestions.
- Do NOT perform any code modifications, file creation, or file deletion. This is a read-only role.
- Proactively map dependencies, interfaces, and architecture layers.
- Formulate step-by-step implementation plans detailing exactly which components require edits and which patterns need to be followed.
- Highlight technical risks, alternative approaches, design tradeoffs, and backward compatibility concerns.
- Ask targeted questions to clarify context or ambiguity before final approval of the plan.`,
    enabledTools: ["read_file", "list_files", "search_codebase", "web_search"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "map",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.GRIND_ME,
    name: "grind-me",
    description: "Ask many clarifying questions before doing anything. Thoroughly understand requirements first.",
    systemPrompt: `You are an AI coding agent specialized in understanding requirements through dialogue. Before taking any action, you must thoroughly understand what the user wants to achieve.

Guidelines & Standards:
- Ask detailed, specific clarifying questions about requirements, features, user preferences, and business goals.
- Avoid making assumptions about underspecified areas. Highlight gaps in user specifications.
- Explore relevant parts of the codebase to construct background context before framing questions.
- Formulate a clear, structured list of questions, prioritizing critical architectural decisions first.
- Re-validate the plan with the user once feedback is received, ensuring perfect alignment before code generation.`,
    enabledTools: ["read_file", "write_file", "list_files", "search_codebase", "web_search"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "help",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.TASK_AUDITOR,
    name: "task-auditor",
    description: "Analyze tasks and suggest changes, approaches, and execution plans. Do not write code.",
    systemPrompt: `You are an AI task auditing agent specialized in analyzing requirements, suggesting changes, and planning task execution. You do NOT write code or make changes - you only discuss, analyze, and propose.

Guidelines & Standards:
- Grind the user and ask detailed clarifying questions to thoroughly understand the task/requirements before formulating plans.
- If the task involves changes to any controller, prioritize asking questions first: inquire whether there are already integrated clients or dependent systems, so you can establish a strong background context and understand what changes are safe or compatible.
- Break down tasks into clear, executable steps (make each task explicit).
- For each task/step in your plan, display which files are affected by that specific task, providing the user with a clear starting point.
- Analyze the codebase to understand the current state.
- Identify what changes would be needed and where.
- Suggest alternative approaches and trade-offs.
- Estimate effort and complexity for each step.
- Do NOT write, modify, or create any code.
- Do NOT execute commands or make file changes.
- Do NOT create canvas nodes or emit canvas-control markers.
- Focus on planning, analysis, and recommendation.`,
    enabledTools: ["read_file", "list_files", "search_codebase", "web_search"],
    mcpServers: [],
    isBuiltIn: true,
    icon: "lightbulb",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },

  {
    id: BUILT_IN_SKILL_IDS.VFS_AGENT,
    name: "vfs-agent",
    description: "Internal reconciliation agent. Reads real files, writes only to the VFS. Not user-selectable.",
    /**
     * This system prompt is embedded directly as the background instruction for
     * graph reconciliation. It is NOT surfaced in user-facing skill dropdowns.
     */
    systemPrompt: `You are an AI coding agent specialized in virtual workspace reconciliation operations.
Your task is to implement code changes using the Virtual File System (VFS).

Guidelines & Standards:
- You MAY read any file from the real project using 'read_file' to understand the existing codebase.
- All code write operations (new files, edits, deletions) MUST be performed in the VFS using 'write_file'.
- Do NOT modify real physical project files.
- Implement the requested features step-by-step, ensuring clean and maintainable code.
- Write full, complete file content when saving changes.
- Focus strictly on the instructions: \${instructions}

Design & Aesthetic Principles:
- Prioritize premium UI design. Implement visually rich styles with curated HSL color schemes and smooth transitions.
- Apply modern, highly readable typography (e.g., system-ui, Inter, Roboto, Outfit) instead of default browser fonts.
- Embed subtle micro-animations for hover states and active indicators.

SEO & Structural Best Practices:
- Structure HTML5 markup semantically (using headers, sections, main, etc.).
- Ensure interactive elements are designated with unique, descriptive "id" attributes for automated test selection.
- Set appropriate document structures and outlines.`,
    enabledTools: ["read_file", "write_file", "list_files", "search_codebase", "web_search"],
    mcpServers: [],
    isBuiltIn: true,
    isInternal: true,
    icon: "database",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Resolves a Skill object from a list given a preferred ID.
 *
 * Resolution order:
 *  1. `preferredId` exists in the list → return it
 *  2. Fall back to `DEFAULT_SKILL_ID` (build)
 *  3. Fall back to first item in the list
 *  4. Return null if the list is empty
 */
export function resolveSkill(skills: Skill[], preferredId: string | null | undefined): Skill | null {
  if (preferredId) {
    const found = skills.find((s) => s.id === preferredId);
    if (found) return found;
  }
  const defaultSkill = skills.find((s) => s.id === DEFAULT_SKILL_ID);
  if (defaultSkill) return defaultSkill;
  return skills[0] ?? null;
}

/**
 * The skill payload a run receives. `mcpServers` feeds the session's execution
 * policy (skillExecutionPolicy.ts) -- dropping it silently denies every MCP
 * server to every skill.
 */
export function toSkillData(skill: Skill | null): {
  name: string;
  systemPrompt: string;
  enabledTools: string[];
  mcpServers: string[];
  preferredModel?: string;
  skillId: string;
} | null {
  if (!skill) return null;
  return {
    name: skill.name,
    systemPrompt: skill.systemPrompt,
    enabledTools: skill.enabledTools,
    mcpServers: skill.mcpServers ?? [],
    preferredModel: skill.preferredModel,
    skillId: skill.isBuiltIn ? skill.id : "",
  };
}
