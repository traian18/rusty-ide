// A run's approach guides on the IDE side (spec 0003): the chat items and log lines for
// deliveries, the outcome records when the run settles, and the IDE's own `approach.find` when
// the helper setting registered it.

import type { HostToolHandler } from "../CoreHarness";
import { withApproachGuides, type SessionRecipe } from "../SessionRecipe";
import type { SmartToolSettingsSnapshot } from "../smartToolConfig";
import type { CommonEvent } from "../../contract";
import { APPROACH_FIND, approachFindHelper, approachFindTool } from "../definitions/approachFindTool";
import { recordApproachOutcome } from "../../../features/approaches";
import { approachGuideHandlers, type AgentEventHandlers } from "./agentEvents";

type GuideEvent = Extract<CommonEvent, { kind: "approach_guide" }>;
type Handled = "ApproachGuideDelivered" | "ApproachGuideWithheld" | "ApproachGuideOutcome";

/** Agent runs get guides; single-turn capabilities (inline chat, skill generation, …) do not. */
const GUIDED = new Set(["agent_chat", "execute_node"]);

export class RunApproaches {
  private workspaceRoot = "";
  private helperFind = false;

  constructor(private readonly runId: () => string, private readonly input: () => unknown, private readonly capability: () => string) {}

  /** The recipe with approach guides on, for an agent run. */
  recipe(recipe: SessionRecipe): SessionRecipe {
    return GUIDED.has(this.capability()) ? withApproachGuides(recipe) : recipe;
  }

  /** Takes the opened session's recipe: where outcomes go, and whether the IDE answers `approach.find`. */
  bind(recipe: SessionRecipe): void {
    this.workspaceRoot = recipe.workspace.root;
    this.helperFind = recipe.approaches?.host_find === true && Boolean(recipe.host_tools?.some((tool) => tool.name === APPROACH_FIND));
  }

  handlers(log: (message: string) => void, show: (event: GuideEvent) => void): Pick<AgentEventHandlers, Handled> {
    return {
      ...approachGuideHandlers(log, show),
      ApproachGuideOutcome: (outcome, envelope) => void recordApproachOutcome({
        workspaceRoot: this.workspaceRoot,
        runId: envelope.run_id ?? this.runId(),
        chatId: (this.input() as { tabId?: string }).tabId,
        agent: envelope.agent_id,
      }, outcome),
    };
  }

  /** The run's host tool handlers, with the helper `approach.find` when the recipe registered it. */
  withHelper(handlers: Record<string, HostToolHandler>): Record<string, HostToolHandler> {
    if (!this.helperFind || handlers[APPROACH_FIND]) return handlers;
    const settings = (this.input() as { smartToolSettings?: SmartToolSettingsSnapshot }).smartToolSettings;
    return { ...handlers, [APPROACH_FIND]: approachFindTool({ workspaceRoot: this.workspaceRoot, helper: approachFindHelper(settings) }) };
  }
}
