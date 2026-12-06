// The `approach.find` host tool's spec, apart from its handler so the session recipe can name
// it without importing the helper model code (see approachFindTool.ts).

import type { HostToolSpec } from "../SessionRecipe";

export const APPROACH_FIND = "approach.find";

export const APPROACH_FIND_TOOL: HostToolSpec = {
  name: APPROACH_FIND,
  description: "Search every approach guide for your situation. Returns up to three matching guide ids with why each applies; read one with approach.load.",
  input_schema: {
    type: "object",
    properties: {
      situation: { type: "string", description: "One or two sentences on what you are doing and what is going wrong, e.g. \"the same test still fails after two fixes\"." },
    },
    required: ["situation"],
  },
};
