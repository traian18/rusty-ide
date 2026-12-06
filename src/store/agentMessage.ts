// A chat message as the store keeps and the chat saves it.

import type { AgentToolCall } from "./types";

export interface AgentActivityEntry {
  /** Display-ready activity text captured with its semantic source. */
  content: string;
  kind: "tool" | "update";
  /** When it was recorded (ms since epoch): places it among the model's messages. Missing in older chats. */
  at?: number;
}

export interface AgentMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool-result" | "console";
  content: string;
  /** Typed activity data for console messages; content remains the persisted compatibility fallback. */
  activityEntries?: AgentActivityEntry[];
  timestamp: string;
  phase?: "query" | "activity" | "response" | "supervisor" | "guide" | "steer";
  /** A `steer` message (sent while a run worked): waiting for the agent's next step, read by it,
   * or given back to the chat box because the run ended first. */
  steer?: "pending" | "delivered" | "not_delivered";
  /** A `guide` message's approach guide and why it came; `withheld` when it was not handed over. */
  guide?: { id: string; version?: number; trigger: string; detail: string; withheld?: string };
  toolCalls?: AgentToolCall[];
  attachments?: { path: string; name: string; isDir?: boolean }[];
  attachmentContext?: string;
  /** Kept word for word when a long chat is trimmed for the model. */
  pinned?: boolean;
  /** Shown while the chat is open but never saved (compaction activity). */
  transient?: boolean;
}
