import { useEffect, useState } from "react";
import type { AgentWait } from "../../../harness/contract";
import { waitLine } from "../waits";

/** Above the chat box while the agent waits (`agent_wait`) for something outside the run: how long
 * it has waited, what for, and a button that has it check now instead of at its next turn. */
export function WaitingBanner({ waits, onCheckNow }: { waits: AgentWait[]; onCheckNow: (callId: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const waiting = waits.length > 0;
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  if (!waiting) return null;
  return (
    <>
      {waits.map((wait) => (
        <div key={wait.callId} className="flex items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)] py-2" role="status">
          <span className="min-w-0 truncate" title={wait.command ? `${wait.reason}\n${wait.command}` : wait.reason}>
            {waitLine(wait, now)}
          </span>
          <button type="button" className="underline flex-shrink-0" onClick={() => onCheckNow(wait.callId)}>
            Check now
          </button>
        </div>
      ))}
    </>
  );
}
