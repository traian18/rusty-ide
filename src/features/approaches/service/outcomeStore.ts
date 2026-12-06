// Records each approach guide outcome a run reports (C31) and reads them back for the Guides
// page. Recording never throws: a run must not fail because its metrics could not be written.

import { approachesClient, type ApproachesClient } from "../client";
import type { OutcomeRecord, RunOutcome } from "../model";

/** What a run knows when core reports an `ApproachGuideOutcome`. */
export interface OutcomeEvent {
  id: string;
  version: number;
  hash: string;
  trigger: string;
  model?: string | null;
  outcome: RunOutcome;
  failed_checks_after: number;
  signals_after: number;
}

export interface OutcomeContext {
  workspaceRoot: string;
  runId: string;
  chatId?: string;
  agent?: string;
}

export async function recordApproachOutcome(context: OutcomeContext, event: OutcomeEvent, client: ApproachesClient = approachesClient): Promise<void> {
  if (!context.workspaceRoot.trim()) return;
  const record: OutcomeRecord = {
    at: new Date().toISOString(),
    run_id: context.runId,
    ...(context.chatId ? { chat_id: context.chatId } : {}),
    ...(context.agent ? { agent: context.agent } : {}),
    ...event,
  };
  try {
    await client.recordOutcome(context.workspaceRoot, record);
  } catch (error) {
    console.warn("[approaches] could not record a guide outcome", error);
  }
}

export async function loadOutcomes(workspaceRoot: string, client: ApproachesClient = approachesClient): Promise<OutcomeRecord[]> {
  if (!workspaceRoot.trim()) return [];
  try {
    return await client.outcomes(workspaceRoot);
  } catch {
    return [];
  }
}
