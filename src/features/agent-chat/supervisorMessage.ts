// How the chat words the supervisor's advice: a message of its own (role "system", phase
// "supervisor"), so it is never sent back to a model as chat history.

import type { CommonEvent } from "../../harness/contract";

type SupervisorEvent = Extract<CommonEvent, { kind: "supervisor" }>;

const TITLES = {
  steer: "The supervisor steered the run",
  replan: "The supervisor asked the run to replan",
  // Auto mode only: the run waited on a choice the user would make; the decision stays in the chat.
  decide: "Auto mode is on, so the supervisor made this decision for you",
  blocked: "The supervisor found the run blocked",
} as const;

export function supervisorMessageText({ verdict, message, blocking }: Pick<SupervisorEvent, "verdict" | "message" | "blocking">): string {
  const when = blocking && verdict !== "decide" ? " before it finished" : "";
  const body = message.trim();
  return `**${TITLES[verdict]}${when}.**${body ? `\n\n${body}` : ""}`;
}
