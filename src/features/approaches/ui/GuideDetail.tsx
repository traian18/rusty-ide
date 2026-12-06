import React from "react";
import { Button, Callout } from "../../../lib/ui";
import type { GuideEntry } from "../index";
import type { GuidesModel } from "./useGuides";
import styles from "./GuidesPanel.module.css";

function Stats({ model }: { model: GuidesModel }) {
  if (model.stats.length === 0) return <p className={styles.hint}>No runs recorded with this guide yet.</p>;
  return (
    <table className={styles.table} aria-label="Outcomes per version">
      <thead><tr><th>Version</th><th>Deliveries</th><th>Passed</th><th>Failed</th><th>Stalled</th></tr></thead>
      <tbody>
        {model.stats.map((row) => (
          <tr key={row.version}><td>v{row.version}</td><td>{row.deliveries}</td><td>{row.passed}</td><td>{row.failed}</td><td>{row.stalled}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

function Runs({ model }: { model: GuidesModel }) {
  if (model.runs.length === 0) return null;
  return (
    <details>
      <summary className={styles.hint}>Runs it was delivered in ({model.runs.length})</summary>
      <table className={styles.table} aria-label="Runs">
        <thead><tr><th>When</th><th>Version</th><th>Trigger</th><th>Outcome</th><th>Model</th><th>Chat</th></tr></thead>
        <tbody>
          {model.runs.slice(0, 50).map((run) => (
            <tr key={`${run.run_id}-${run.at}`}>
              <td>{new Date(run.at).toLocaleString()}</td><td>v{run.version}</td><td>{run.trigger}</td>
              <td>{run.outcome}</td><td>{run.model ?? ""}</td><td>{run.chat_id ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Editor({ model, guide }: { model: GuidesModel; guide: GuideEntry }) {
  if (!guide.file) return <p className={styles.hint}>A bundled guide. To change it, add a guide with the same id to the workspace's skills folder.</p>;
  if (!model.file) return <p className={styles.hint}>Reading {guide.file}…</p>;
  const changed = model.file.draft !== model.file.original;
  return (
    <>
      <label className={styles.hint} htmlFor="guide-editor">{guide.file}</label>
      <textarea id="guide-editor" className={styles.editor} value={model.file.draft} onChange={(event) => model.setDraft(event.target.value)} spellCheck={false} />
      <div className={styles.actions}>
        <Button variant="primary" disabled={!changed} onClick={() => void model.save()}>Save (a changed body becomes v{guide.version + 1})</Button>
        <Button variant="ghost" disabled={!changed} onClick={() => model.file && model.setDraft(model.file.original)}>Discard</Button>
      </div>
    </>
  );
}

/** One guide: where it comes from, its outcomes per version, its runs and its file. */
export function GuideDetail({ model, guide, children }: { model: GuidesModel; guide: GuideEntry; children?: React.ReactNode }) {
  return (
    <div className={styles.detail}>
      <div>
        <h3 className={styles.title}>{guide.title || guide.id}</h3>
        <p className={styles.hint}>{guide.id} · {guide.source} · v{guide.version} · about {guide.tokens} tokens</p>
        <p className={styles.hint}>Use when: {guide.use_when}</p>
        {guide.triggers.length > 0 && <p className={styles.hint}>Triggers: {guide.triggers.join(", ")}</p>}
      </div>
      {model.outsideEdit && (
        <Callout variant="warning">
          Edited outside the app: the file differs from what runs on v{guide.version} received, so this version's numbers mix two texts.
        </Callout>
      )}
      <Stats model={model} />
      <Runs model={model} />
      {children}
      <Editor model={model} guide={guide} />
    </div>
  );
}
