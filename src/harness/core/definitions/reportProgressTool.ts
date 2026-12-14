// ============================================================
// definitions/reportProgressTool.ts -- "report_progress": a short update
// and the next action, shown to the person following the chat.
// ============================================================

import type { CapabilityEvent } from "../../contract";
import type { HostToolHandler } from "../CoreHarness";
import type { HostToolSpec } from "../SessionRecipe";

export const REPORT_PROGRESS_TOOL: HostToolSpec = {
  name: "report_progress",
  description: "Publish a brief progress update and the next action to the conversation. Do not include internal reasoning.",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "Brief evidence-based summary of what you know and why the next step is useful." },
      nextAction: { type: "string", description: "The action you are taking right after this update, in this same turn." },
    },
    required: ["summary", "nextAction"],
  },
};

export function reportProgressTool(onEvent: (event: CapabilityEvent<"agent_chat">) => void): HostToolHandler {
  return async (args) => {
    const parsed = args as { summary?: unknown; nextAction?: unknown } | undefined;
    const summary = String(parsed?.summary ?? "");
    const nextAction = String(parsed?.nextAction ?? "");
    onEvent({ kind: "progress", content: `${summary}\n\nNext: ${nextAction}` });
    return { ok: true, output: "Progress update shown to the user." };
  };
}
