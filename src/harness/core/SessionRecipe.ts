// ============================================================
// SessionRecipe.ts — TypeScript mirror of the Rust-side
// `SessionRecipe`/`WorkspaceRecipe`/`WorkspaceBinding`/`HostToolSpec`
// (src-tauri/src/harness/recipe.rs), field-for-field, snake_case: this
// shape is sent verbatim as `harness_create_session`'s `recipe` argument,
// which serde deserializes with `#[serde(rename_all = "snake_case")]`.
//
// `McpServerSpec`/`SkillsSpec` are `import type`-ed from the SDK
// (`@rusty/harness-sdk`) rather than redeclared here -- recipe.rs reuses
// rusty-core's own `harness_protocol::mcp::McpServerSpec` /
// `harness_protocol::skills::SkillsSpec` directly (HARNESS_CONTRACT_PLAN.md
// decision 2), and the SDK's types.ts already mirrors those exactly.
//
// `ExecutionParams`/`ReasoningEffort`/`ResponseFormat` are NOT in the SDK
// yet (upstream ask U4) -- mirrored here by hand from
// `harness_protocol::backend::ExecutionParams`
// (rusty-core/crates/harness-protocol/src/backend.rs). Replace this with an
// `import type` from the SDK once U4 lands; until then keep the two in sync
// by hand.
// ============================================================

import type { ApproachSettings, ExecutionPolicy, McpServerSpec, SkillsSpec } from "@rusty/harness-sdk";
import { APPROACH_FIND_TOOL } from "./definitions/approachFindSpec";
import { approachSettingsWire, loadApproachGuideSettings, loadSecretShieldPolicy, normalizeSecretShieldPolicy } from "../../features/settings";
export type WorkspaceBinding = "host" | "disk";

export interface WorkspaceRecipe {
  root: string;
  /** Omitted means "host" on the Rust side (`WorkspaceBinding::default()`). */
  binding?: WorkspaceBinding;
}

/**
 * One tool the IDE itself implements, registered as a `HostToolExecutor`.
 * See recipe.rs's `HostToolSpec` doc comment for why this can't yet carry
 * rusty-core's own built-in tools (upstream ask U1).
 */
export interface HostToolSpec {
  name: string;
  description?: string;
  input_schema?: unknown;
}

export type ReasoningEffort = "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

export type ResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; name: string; schema: unknown; strict?: boolean };

/**
 * Mirrors `harness_protocol::backend::ExecutionParams`. Every field is
 * optional -- `#[serde(default)]` on the Rust struct means an absent field
 * means "use the provider's own default" (or, for a `ConfigureExecution`
 * mutation, "leave whatever was set before"), not "clear a previous value".
 */
export interface ExecutionParams {
  model?: string;
  max_tokens?: number;
  temperature?: number;
  stop_sequences?: string[];
  reasoning_effort?: ReasoningEffort;
  extended_thinking?: boolean;
  response_format?: ResponseFormat;
  provider_options?: unknown;
}

export interface SessionRecipe {
  /** Outbound credential policy. Missing recipes default to mask in Rust. */
  secret_shield_policy?: "off" | "warn" | "mask" | "block";
  execution_policy?: ExecutionPolicy;
  workspace: WorkspaceRecipe;
  integration: string;
  integration_config?: unknown;
  execution_params?: ExecutionParams;
  system_prompt?: string;
  host_tools?: HostToolSpec[];
  mcp_servers?: McpServerSpec[];
  skills?: SkillsSpec;
  /** Approach guide delivery bounds. Set → the Tauri host fills the user,
   * workspace and repository guide folders and languages `skills` leaves empty. */
  approaches?: ApproachSettings;
  /** Registers rusty-core's own built-in `web_fetch` tool directly into
   * this session's registry (never a `host_tools`/`HostBridge` round trip --
   * see recipe.rs's own doc comment on `register_optional_builtin_tools`). */
  enable_web_fetch?: boolean;
  /** Registers `agent_spawn`'s descriptor so the model can see and call it;
   * rusty-core's own `agent_runner.rs` handles the actual spawning. */
  enable_agent_spawn?: boolean;
  /** Long-conversation compaction. Absent means rusty-core's default. */
  context_compaction?: {
    mode: "standard" | "smart";
    /** The model's context window in tokens, when the catalog knows it. */
    context_window?: number;
    /** The effective model id (`execution_params.model`) the window belongs to. */
    model?: string;
    /** The windows of other models the session may switch to, by effective model id. */
    model_windows?: Record<string, number>;
    jev?: { api_key: string; model_id: string; confidence?: number };
  };
  /** Behavior profile for the root agent (`.rusty/profiles/`); absent → workspace default. */
  behavior_profile?: { id: string; revision?: number };
  /** A profile document for this kind of session, used when `behavior_profile` is
   * absent and the workspace's `.rusty/profiles/config.json` names no default. */
  default_profile?: Record<string, unknown>;
  /** Repository documentation as context; the host attaches the workspace's repository services. */
  repository_context?: { enabled?: boolean; active_file?: string; active_repository?: string; touched?: string[]; task?: string; max_chars?: number };
  /** An orchestration definition to run with `startWorkflow` instead of a
   * prompt (see src-tauri/src/harness/workflow.rs). */
  workflow?: unknown;
}

export function withSecretShieldPolicy(recipe: SessionRecipe): SessionRecipe {
  return {
    ...recipe,
    secret_shield_policy: normalizeSecretShieldPolicy(
      recipe.secret_shield_policy ?? loadSecretShieldPolicy(),
    ),
  };
}

/** The skills request an agent run gets so approach guides are listed:
 * bundled guides plus the workspace folder; the host adds the user,
 * workspace and repository layers and the languages. */
export const APPROACH_GUIDE_SKILLS: SkillsSpec = {
  include_bundled: true,
  include_workspace_dir: true,
  layers: [],
  languages: [],
};

/** Turns approach guides on for an agent run (spec 0003, T13). The catalog
 * is listed whatever the settings say; they only bound host delivery. A
 * recipe that already names its skills or approaches keeps them. */
export function withApproachGuides(recipe: SessionRecipe, settings = loadApproachGuideSettings()): SessionRecipe {
  const approaches = recipe.approaches ?? approachSettingsWire(settings);
  // With the helper on, the IDE answers `approach.find` (definitions/approachFindTool.ts).
  const helper = approaches.host_find === true && !recipe.host_tools?.some((tool) => tool.name === APPROACH_FIND_TOOL.name);
  return {
    ...recipe,
    skills: recipe.skills ?? { ...APPROACH_GUIDE_SKILLS },
    approaches,
    ...(helper ? { host_tools: [...(recipe.host_tools ?? []), APPROACH_FIND_TOOL] } : {}),
  };
}

export const toSdkSessionRecipe = withSecretShieldPolicy;
