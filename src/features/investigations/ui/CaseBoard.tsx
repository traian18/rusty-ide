import { Button, Callout } from "../../../lib/ui";
import { boardLine, caseFile, hypothesisRows, phaseSteps, type Investigation } from "../index";
import styles from "./Investigations.module.css";

function Phases({ investigation }: { investigation: Investigation }) {
  return (
    <ol className={styles.phases} aria-label="Phases">
      {phaseSteps(investigation.phase).map(({ phase, state }) => (
        <li key={phase} className={styles.phase} data-state={state} aria-current={state === "current" ? "step" : undefined}>{phase}</li>
      ))}
    </ol>
  );
}

function Hypotheses({ investigation }: { investigation: Investigation }) {
  const rows = hypothesisRows(investigation);
  if (rows.length === 0) return <p className={styles.hint}>No hypotheses yet.</p>;
  return (
    <table className={styles.table} aria-label="Hypotheses">
      <thead><tr><th>Id</th><th>Statement</th><th>Kind</th><th>Status</th><th title="Evidence that supports / refutes it">For / against</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className={styles.mono}>{row.id}</td>
            <td>{row.statement}{row.note ? <div className={styles.hint}>{row.note}</div> : null}</td>
            <td>{row.kind}</td>
            <td><span className={styles.status} data-status={row.status}>{row.status}</span>{row.static_only ? <span className={styles.hint}> static only</span> : null}</td>
            <td title={row.runtime ? "Supported by the target running" : undefined}>{row.supports} / {row.refutes}{row.runtime ? " ▶" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function EvidenceList({ investigation, open }: { investigation: Investigation; open(file: string): void }) {
  if (investigation.evidence.length === 0) return <p className={styles.hint}>No evidence yet.</p>;
  return (
    <table className={styles.table} aria-label="Evidence">
      <thead><tr><th>Id</th><th>Kind</th><th>Summary</th><th>Bears on</th><th>By</th></tr></thead>
      <tbody>
        {investigation.evidence.map((evidence) => (
          <tr key={evidence.id}>
            <td className={styles.mono}>{evidence.id}</td>
            <td>{evidence.kind}</td>
            <td>
              {evidence.summary}
              {evidence.location ? <div className={`${styles.hint} ${styles.mono}`}>{evidence.location}</div> : null}
              {evidence.detail_file ? (
                <button type="button" className={styles.link} onClick={() => open(caseFile(investigation.id, evidence.detail_file))}>full output</button>
              ) : null}
            </td>
            <td>{evidence.hypotheses.join(", ")}{evidence.hypotheses.length ? ` (${evidence.stance})` : evidence.stance}</td>
            <td>{evidence.by}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One case's board: the question, the phases, the hypotheses, the evidence and the model. */
export function CaseBoard({ investigation, openFile }: { investigation: Investigation; openFile(file: string): void }) {
  return (
    <article className={styles.detail} aria-label={investigation.title}>
      <header className={styles.caseHeader}>
        <div>
          <h3 className={styles.caseTitle}>{investigation.title}</h3>
          <p className={styles.hint}>{investigation.target.kind}: {investigation.target.description} · {boardLine(investigation)}</p>
        </div>
        <Button variant="ghost" onClick={() => openFile(caseFile(investigation.id))}>Open case.md</Button>
      </header>
      <p className={styles.question}>{investigation.question}</p>
      {investigation.answer_criteria ? <p className={styles.hint}>Answered when: {investigation.answer_criteria}</p> : null}
      <Phases investigation={investigation} />
      {investigation.status === "paused" && investigation.pause_reason ? <Callout variant="warning">Paused: {investigation.pause_reason}</Callout> : null}
      {investigation.conclusion ? <Callout variant="success">{investigation.conclusion}</Callout> : null}
      <h4 className={styles.subhead}>Hypotheses</h4>
      <Hypotheses investigation={investigation} />
      <h4 className={styles.subhead}>Evidence</h4>
      <EvidenceList investigation={investigation} open={openFile} />
      {investigation.model.length > 0 ? (
        <>
          <h4 className={styles.subhead}>Behaviour model</h4>
          {investigation.model.map((section) => (
            <details key={section.title} className={styles.section} open>
              <summary>{section.title}</summary>
              <pre className={styles.body}>{section.body}</pre>
            </details>
          ))}
        </>
      ) : null}
    </article>
  );
}
