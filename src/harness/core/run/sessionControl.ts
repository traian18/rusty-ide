// Telling a run's session to stop, or passing it the user's message ("steer"). A workflow run is
// told through its workflow, which passes the message on to its running step's agent; any other
// run's session is told directly.

import type { CoreEngine } from "../engine/CoreEngineClient";
import { errorMessage } from "./failures";

/** Stops the session's run (in a workflow, the whole workflow). */
export function stopSession(engine: CoreEngine, inWorkflow: boolean, id: string): Promise<void> {
  if (inWorkflow && engine.workflowControl) return engine.workflowControl(id, { type: "cancel" });
  return engine.mutate(id, { type: "cancel" });
}

/** What steering needs of a run, besides its `started` promise. */
export interface SteerTarget {
  readonly engine: CoreEngine;
  sessionId(): string | undefined;
  isSettled(): boolean;
  log(message: string): void;
}

/** Sends `text` to the run's agent without stopping it: core adds it to the agent's conversation
 * at its next step. False when it could not be sent: the run never started, has ended, or core
 * refused it. */
export async function steerSession(run: SteerTarget, started: Promise<void>, inWorkflow: boolean, text: string): Promise<boolean> {
  try {
    await started;
  } catch {
    return false;
  }
  const id = run.sessionId();
  if (run.isSettled() || !id) return false;
  try {
    if (inWorkflow && run.engine.workflowControl) await run.engine.workflowControl(id, { type: "steer", text });
    else await run.engine.mutate(id, { type: "steer", payload: { text, attachments: [] } });
    return !run.isSettled();
  } catch (error: unknown) {
    run.log(`Could not send your message to the agent: ${errorMessage(error)}`);
    return false;
  }
}
