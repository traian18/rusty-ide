import { agentChatClient } from "../client";
import type { AgentMessage } from "../../../store/types";

/** Old conversation files have no modifiedFiles field. */
export function readModifiedFiles(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((path): path is string => typeof path === "string" && path.length > 0))]
    : [];
}

/** The workflow a saved conversation follows (absent in older files). */
/** The Implement change a chat follows, and the workflow that implements it. */
export interface FollowedSpec {
  root: string;
  change: string;
  step: "implement";
  workflowPath: string;
}

export function readFollowedSpec(value: unknown): FollowedSpec | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { root, change, step, workflowPath } = value as Record<string, unknown>;
  return typeof root === "string" && typeof change === "string" && step === "implement" && typeof workflowPath === "string"
    ? { root, change, step, workflowPath }
    : undefined;
}

/** The model a saved conversation ran on (absent in older files). */
export function readChatModel(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function readChatWorkflow(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Whether a saved conversation lets a running workflow hand over to another (off in older files). */
export function readFlowSwitching(value: unknown): boolean {
  return value === true;
}

/** What a chat saves of its messages: everything but what was only shown while it was open
 * (compaction activity), so a reopened chat never shows it. */
export function savedMessages(messages: AgentMessage[]): AgentMessage[] {
  return messages.some((message) => message.transient) ? messages.filter((message) => !message.transient) : messages;
}

/** Each conversation owns its save queue. Capture JSON before an async
 * write so closing a tab or switching chats cannot change what is saved. */
export class AgentChatSaveQueue {
  path: string | null;
  private chatId: string | null = null;
  private pending: Promise<void> = Promise.resolve();

  constructor(path: string | null = null) {
    this.path = path;
  }

  /** `workflow` is the path of the workflow this chat follows, if any;
   * `historySummary` is its smart-compaction summary of earlier turns;
   * `followedSpec` the Implement change it works on; `model` the model it runs on; `todos` its plan
   * (the task list), so a later message or a restart carries on with it. */
  save(rootDir: string, tabId: string, messages: AgentMessage[], modifiedFiles: string[], workflow?: string, workflowCheckpoint?: unknown, flowSwitching?: boolean, historySummary?: unknown, followedSpec?: FollowedSpec, model?: string, todos?: readonly unknown[]): Promise<void> {
    const chatId = this.chatId ??= `agent_${tabId}_${crypto.randomUUID()}`;
    const content = JSON.stringify({
      tabId, messages: savedMessages(messages), modifiedFiles: readModifiedFiles(modifiedFiles), savedAt: new Date().toISOString(),
      ...(workflow ? { workflow } : {}),
      ...(workflowCheckpoint ? { workflowCheckpoint } : {}),
      ...(flowSwitching ? { flowSwitching: true } : {}),
      ...(historySummary ? { historySummary } : {}),
      ...(followedSpec ? { followedSpec } : {}),
      ...(model ? { model } : {}),
      ...(todos?.length ? { todos } : {}),
    });
    this.pending = this.pending.catch(() => {}).then(async () => {
      if (this.path) {
        await agentChatClient.writeFile(this.path, content);
      } else {
        this.path = await agentChatClient.saveChatHistory(rootDir, chatId, content);
      }
    });
    return this.pending;
  }

  flushed(): Promise<void> {
    return this.pending;
  }
}
