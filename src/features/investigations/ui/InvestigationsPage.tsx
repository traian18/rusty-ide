import { RefreshCw } from "lucide-react";
import { Button, Callout } from "../../../lib/ui";
import { investigationsClient, type InvestigationsClient } from "../index";
import { CaseBoard } from "./CaseBoard";
import { useInvestigations } from "./useInvestigations";
import styles from "./Investigations.module.css";

export interface InvestigationsPageProps {
  /** The workspace folder; cases live in its .rusty/investigations. */
  root: string;
  /** Opens a file by its path from `root`. */
  openFile(file: string): void;
  /** Injected in tests; the app uses the Tauri client. */
  client?: InvestigationsClient;
}

/** The cases the Reverse engineer skill keeps, each with its board. Read only: a run changes them. */
export function InvestigationsPage({ root, openFile, client = investigationsClient }: InvestigationsPageProps) {
  const model = useInvestigations(client, root);
  return (
    <section className={styles.page} aria-labelledby="investigations-heading">
      <div className={styles.header}>
        <h2 id="investigations-heading" className={styles.title}>Investigations</h2>
        <Button variant="ghost" icon={<RefreshCw size={14} />} onClick={() => void model.reload()}>Refresh</Button>
      </div>
      <p className={styles.hint}>
        What the Reverse engineer skill found out, case by case: the question, the hypotheses, the evidence behind them and the
        behaviour model. The cases stay on this machine, in .rusty/investigations.
      </p>
      {model.error ? <Callout variant="danger">{model.error}</Callout> : null}
      {!model.loading && model.cases.length === 0 ? (
        <p className={styles.hint}>No investigations yet. Start one in a chat with the Reverse engineer skill, or /investigate.</p>
      ) : (
        <div className={styles.layout}>
          <ul className={styles.list} aria-label="Cases">
            {model.cases.map((item) => (
              <li key={item.id}>
                <button type="button" className={styles.item} aria-current={item.id === model.selectedId} onClick={() => model.select(item.id)}>
                  <span className={styles.itemTitle}>{item.title}</span>
                  <span className={styles.status} data-status={item.status}>{item.status}</span>
                  <span className={styles.itemMeta}>{item.phase} · {item.updated_at.slice(0, 16).replace("T", " ")}</span>
                </button>
              </li>
            ))}
          </ul>
          {model.selected ? <CaseBoard investigation={model.selected.case} openFile={openFile} /> : null}
        </div>
      )}
    </section>
  );
}
