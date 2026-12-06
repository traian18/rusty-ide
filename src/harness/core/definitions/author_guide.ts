// author_guide: one model turn, no tools, that proposes a new text for an approach guide from
// runs where it was delivered and the run failed or stalled (spec 0003, T18). The prompt and the
// parsing of the answer live in features/approaches; this returns the model's text as it is.

import type { CustomProvider } from "../../../store/types";
import type { AuthorGuideInput, CapabilityResult } from "../../contract";
import type { CoreCapabilityDefinition } from "../CoreHarness";
import { CORE_MAX_TOKENS, mapProviderToIntegration } from "../providerMapping";
import type { SessionRecipe } from "../SessionRecipe";
import type { Transcript } from "../transcript";
import { GUIDE_AUTHOR_SYSTEM_PROMPT } from "../../../features/approaches";

export const authorGuideDefinition: CoreCapabilityDefinition<"author_guide"> = {
  capability: "author_guide",

  supports: (input) => mapProviderToIntegration(input.customProvider as CustomProvider, input.model).supported,

  recipe: (input: AuthorGuideInput): SessionRecipe => {
    const mapped = mapProviderToIntegration(input.customProvider as CustomProvider, input.model);
    if (!mapped.supported) throw new Error(`CoreHarness: author_guide cannot run on core -- ${mapped.reason}`);
    return {
      workspace: { root: input.workspaceRoot, binding: "host" },
      integration: mapped.integration,
      integration_config: mapped.integration_config,
      execution_params: { model: mapped.model ?? input.model, max_tokens: CORE_MAX_TOKENS, reasoning_effort: mapped.reasoningEffort },
      system_prompt: GUIDE_AUTHOR_SYSTEM_PROMPT,
    };
  },

  promptText: (input) => input.prompt,

  toResult: (transcript: Transcript): CapabilityResult<"author_guide"> => ({ answer: transcript.lastMessageText() }),

  usageContext: (input) => ({ workspaceRoot: input.workspaceRoot, model: input.model }),
};
