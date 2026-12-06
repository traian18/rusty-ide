// Messages sent while a run works: an instruction or a question for the running agent. The run is
// not stopped: core adds the message to the agent's conversation at its next step (once the tool
// calls in flight have returned; in a workflow, the running step's agent) and the agent carries on
// with it. The chat shows it as the user's message, "waiting" until core says it was read; one the
// run ended before reading goes back into the chat box.

import { notify } from "../notifications";
import { useWorkspaceStore, type AgentMessage } from "../../store";

type SteerStatus = NonNullable<AgentMessage["steer"]>;
import { buildAttachmentContext } from "./service/contextAttachmentService";
import { nextMessageId, type AgentTurn, type PendingSteer } from "./ui/turn";
import type { AttachedFile } from "./sendMessage";

/** What the agent receives: the message, and that it should take it in and keep working. Without
 * the note a question would end the run, since the model would answer it and stop. */
export function steerPrompt(text: string): string {
  return `${text}\n\n<system-reminder>The user sent the message above while you were working. Take it into account from now on; if it is a question, answer it briefly in your reply. Then carry on with the task: do not end your turn because of this message unless the user asks you to stop.</system-reminder>`;
}

function setSteerStatus(turn: AgentTurn, messageId: string, steer: SteerStatus): void {
  const store = useWorkspaceStore.getState();
  const messages = store.agentChats[turn.chatId];
  if (!messages?.some((message) => message.id === messageId)) return;
  store.setAgentMessages(turn.chatId, messages.map((message) => message.id === messageId ? { ...message, steer } : message));
}

async function send(turn: AgentTurn, steer: PendingSteer): Promise<void> {
  const run = turn.state.agentRun;
  if (!run?.steer) return;
  steer.sent = true;
  const sent = await run.steer(steer.toSend);
  if (!sent && turn.state.steers.includes(steer)) giveBack(turn, [steer]);
}

/** Puts messages the run did not read back into the chat box, so nothing typed is lost. */
function giveBack(turn: AgentTurn, steers: PendingSteer[]): void {
  if (steers.length === 0) return;
  turn.state.steers = turn.state.steers.filter((steer) => !steers.includes(steer));
  for (const steer of steers) setSteerStatus(turn, steer.messageId, "not_delivered");
  if (turn.state.disposed) return;
  turn.ui.setMessage(steers.map((steer) => steer.text).join("\n\n"));
  notify("Message not read", "The run ended before the agent read your message; it is back in the chat box.", "info");
  void turn.chat.save();
}

/** Sends the chat box's message to the running agent. The message shows in the chat at once. */
export async function steerMessage(turn: AgentTurn, draft: string, attachedFiles: AttachedFile[]): Promise<void> {
  const attachments = attachedFiles.map((file) => ({ path: file.path, name: file.name, isDir: file.isDir }));
  const attachmentContext = await buildAttachmentContext(attachedFiles);
  const text = draft.trim() || (attachments.length > 0 ? "Inspect the attached context." : "");
  if (!text) return;
  const message: AgentMessage = {
    id: nextMessageId(), role: "user", content: text, timestamp: new Date().toISOString(), phase: "steer", steer: "pending",
    attachments, attachmentContext: attachmentContext || undefined,
  };
  turn.ui.setMessage("");
  turn.addMessage(message);
  // What the agent does from here on shows after the message.
  turn.state.responseStream?.startSegment();
  turn.activity.startMessage();
  turn.activity.report("You sent a message; the agent reads it at its next step.");
  const steer: PendingSteer = {
    messageId: message.id, text,
    toSend: steerPrompt(attachmentContext ? `${text}\n\n${attachmentContext}` : text),
    sent: false,
  };
  turn.state.steers.push(steer);
  void turn.chat.save();
  // Before the run has started (a workflow or model still being chosen) it waits for the run.
  if (turn.state.agentRun) await send(turn, steer);
}

/** The run started: messages sent before it go to it now. */
export function sendHeldSteers(turn: AgentTurn): void {
  for (const steer of turn.state.steers.filter((pending) => !pending.sent)) void send(turn, steer);
}

/** Core read a message: the oldest one waiting with that text is marked read. */
export function steerDelivered(turn: AgentTurn, toSend: string): void {
  const steer = turn.state.steers.find((pending) => pending.sent && pending.toSend === toSend);
  if (!steer) return;
  turn.state.steers = turn.state.steers.filter((pending) => pending !== steer);
  setSteerStatus(turn, steer.messageId, "delivered");
  turn.activity.report("The agent read your message.");
  void turn.chat.save();
}

/** A run ended: what it was sent but did not read goes back to the chat box. Messages still waiting
 * for a run to start (a workflow handing over to the next) stay for that run. */
export function returnUnreadSteers(turn: AgentTurn): void {
  giveBack(turn, turn.state.steers.filter((steer) => steer.sent));
}

/** The turn ended with no run left to read them: every waiting message goes back. */
export function returnAllSteers(turn: AgentTurn): void {
  giveBack(turn, [...turn.state.steers]);
}
