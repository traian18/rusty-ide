import { Button, Callout } from "../../../lib/ui";
import { lineDiff, type GuideEntry } from "../index";
import { useGuideProposal } from "./useGuideProposal";
import type { GuidesModel } from "./useGuides";
import styles from "./GuidesPanel.module.css";

function Diff({ before, after }: { before: string; after: string }) {
  return (
    <pre className={styles.diff} aria-label="Proposed changes">
      {lineDiff(before, after).map((line, index) => (
        <div key={index} className={line.kind === "added" ? styles.added : line.kind === "removed" ? styles.removed : undefined}>
          {line.kind === "added" ? "+ " : line.kind === "removed" ? "- " : "  "}{line.text}
        </div>
      ))}
    </pre>
  );
}

/** "Propose edits": only on request, shown as a diff, written only on approval (C34–C36). */
export function GuideProposal({ model, guide }: { model: GuidesModel; guide: GuideEntry }) {
  const original = model.file?.original;
  const flow = useGuideProposal(guide, original, model.records, model.afterWrite);
  if (!guide.file) return null;
  const { proposal } = flow;
  return (
    <section aria-label="Proposed edits">
      <div className={styles.actions}>
        <Button disabled={flow.busy || !original || flow.runs.length === 0} loading={flow.busy} onClick={() => void flow.propose()}>
          {flow.runs.length === 0 ? "No failed or stalled runs to learn from" : `Propose edits from ${flow.runs.length} failed or stalled run(s)`}
        </Button>
        {flow.busy && <Button variant="ghost" onClick={flow.cancel}>Stop</Button>}
      </div>
      {flow.error && <Callout variant="danger">{flow.error}</Callout>}
      {proposal && !proposal.changed && (
        <Callout variant="info">The author found nothing in the guide to change.{proposal.reasons.length ? ` ${proposal.reasons.join(" ")}` : ""}</Callout>
      )}
      {proposal?.changed && original && (
        <>
          <p className={styles.hint}>Nothing is written until you approve. Approving saves it as v{guide.version + 1}.</p>
          {proposal.reasons.length > 0 && <ul className={styles.hint}>{proposal.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
          {proposal.runs.length > 0 && <p className={styles.hint}>Drew on: {proposal.runs.join(", ")}</p>}
          <Diff before={original} after={proposal.text} />
          <div className={styles.actions}>
            <Button variant="primary" onClick={() => void flow.approve()}>Approve and save</Button>
            <Button variant="ghost" onClick={flow.reject}>Reject</Button>
          </div>
        </>
      )}
    </section>
  );
}
