// ============================================================
// agent-chat/investigateCommand.ts -- the /investigate command typed in the
// Agent tab:
//
//   /investigate <question>   work out how something behaves, or why it
//                             misbehaves, in this chat
//
// It switches the chat to the Reverse engineer skill and the single agent
// (no workflow), and sends the question with the instruction to work it
// through the investigation case file (.rusty/investigations).
// ============================================================

const COMMAND = /^\/investigate(?=\s|$)/i;

/** Whether `draft` is an /investigate command. */
export function isInvestigateCommand(draft: string): boolean {
  return COMMAND.test(draft.trim());
}

/** The question after /investigate; empty when none was given. */
export function investigateQuestion(draft: string): string {
  return draft.trim().replace(COMMAND, "").trim();
}

/** The message the agent receives for `question`. */
export function investigateMessage(question: string): string {
  return `Investigate: ${question}\n\nWork it through the investigation case file: list the existing cases first and reopen a matching one, otherwise start one.`;
}
