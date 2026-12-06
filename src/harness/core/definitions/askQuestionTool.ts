// definitions/askQuestionTool.ts — `ask_user_question`: the agent's question to the user.
//
// A question is the last step of the agent's own work on a choice, not the start of it: before asking,
// the agent reads the code and works out the answers (the values, the names, the approach), puts 2-4 of
// them as options and marks the one it would pick as `recommended`. A call without options, or without
// exactly one recommended option, is sent back to do that work first. The user can pick any option or
// type their own answer; Auto mode always takes the recommended one (see autoMode.ts), so the run never
// waits on an answer it could have worked out itself.
//
// Why: the 2026-12-05 exxora run asked four times for "the three capacity numbers" with no values in its
// options. Auto mode took the first option, "Provide expected limits", which only said the user would
// type them, and the run ended each turn on the same question.

import type { AgentQuestion, RunHost } from "../../contract";
import type { HostToolHandler } from "../CoreHarness";
import type { HostToolSpec } from "../SessionRecipe";
import { autoQuestionReply, isAutoMode } from "../../autoMode";

export const ASK_USER_QUESTION_TOOL_NAME = "ask_user_question";

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;

export const ASK_USER_QUESTION_TOOL: HostToolSpec = {
  name: ASK_USER_QUESTION_TOOL_NAME,
  description: "Ask the user to choose when a product or implementation choice blocks progress. Work out the answers first: read the code and docs, compute the values (numbers, limits, names, the approach) and offer 2-4 complete options the run can act on as written, never 'the user provides X'. Mark exactly one option recommended: the one you would pick, with why in its description. In Auto mode nobody answers and the recommended option is taken.",
  input_schema: {
    type: "object",
    properties: {
      question: { type: "string", description: "The concise question to show the user." },
      options: {
        type: "array",
        minItems: MIN_OPTIONS,
        maxItems: MAX_OPTIONS,
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "A complete answer with its concrete values, e.g. 'Up to 500 employees, 31-day calendar, 366-day reports'." },
            description: { type: "string", description: "Its trade-off; for the recommended option, why you recommend it." },
            recommended: { type: "boolean", description: "True on exactly one option: the one you would pick." },
          },
          required: ["label"],
        },
        description: "2-4 worked-out answers, exactly one with recommended: true.",
      },
    },
    required: ["question", "options"],
  },
};

export const ASK_USER_QUESTION_GUIDE = "- 'ask_user_question': Pause for a user decision between 2-4 options you worked out yourself, exactly one marked recommended (taken in Auto mode).";

/** The prompt's rule for questions, shared by the chat prompts. */
export const QUESTIONS_RULE = "- When a material product, UX, or architecture decision cannot be inferred safely, work out the answers before you ask: read the code and docs, compute the values, and offer them with 'ask_user_question' as 2-4 concrete options with their trade-offs, exactly one marked recommended. Never ask the user to supply a value you can propose yourself.";

type Option = AgentQuestion["options"][number];

const WORK_IT_OUT = "Work out the answers yourself first: read the code and docs, compute the values (numbers, limits, names, the approach), and call 'ask_user_question' again with 2-4 complete options the run can act on as written";

/** The question's options, or what the agent must fix before it can ask. */
export function questionOptions(raw: unknown): Option[] | string {
  const options: Option[] = (Array.isArray(raw) ? raw : [])
    .filter((option): option is Option => typeof option === "object" && option !== null && typeof (option as Option).label === "string" && (option as Option).label.trim().length > 0)
    .slice(0, MAX_OPTIONS)
    .map((option) => ({
      label: option.label.trim(),
      ...(typeof option.description === "string" && option.description.trim() ? { description: option.description.trim() } : {}),
      ...(option.recommended === true ? { recommended: true } : {}),
    }));
  if (options.length < MIN_OPTIONS) {
    return `Not asked: the question has ${options.length === 0 ? "no options" : "one option"}. ${WORK_IT_OUT}, and mark the one you would pick with recommended: true.`;
  }
  const recommended = options.filter((option) => option.recommended).length;
  if (recommended !== 1) {
    return `Not asked: ${recommended === 0 ? "no option is" : `${recommended} options are`} marked recommended. Mark exactly one, the one you would pick, with recommended: true and say why in its description. ${WORK_IT_OUT}.`;
  }
  return options;
}

export function askUserQuestionTool(host: RunHost): HostToolHandler {
  return async (args, signal) => {
    if (!host.askQuestion) {
      return { ok: false, error: "This session cannot ask the user a question." };
    }
    const parsed = args as { question?: unknown; options?: unknown } | undefined;
    const question = String(parsed?.question ?? "");
    const options = questionOptions(parsed?.options);
    if (typeof options === "string") return { ok: false, error: options };
    try {
      const answer = await host.askQuestion({ requestId: crypto.randomUUID(), question, options }, signal);
      if (isAutoMode()) {
        return { ok: true, output: autoQuestionReply(answer) };
      }
      return { ok: true, output: answer.trim() || "The user did not provide an answer." };
    } catch (error: unknown) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}
