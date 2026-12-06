import React from "react";
import { Callout } from "../../../lib/ui";
import { GuideDetail } from "./GuideDetail";
import { GuideProposal } from "./GuideProposal";
import { useGuides, type GuideView } from "./useGuides";
import styles from "./GuidesPanel.module.css";

function GuideItem({ view, current, onSelect }: { view: GuideView; current: boolean; onSelect: () => void }) {
  const { guide, badge, deliveries } = view;
  return (
    <li>
      <button type="button" className={styles.item} aria-current={current} onClick={onSelect}
        aria-label={`${guide.id}, ${guide.source}, version ${guide.version}${badge ? `, ${badge} failed or stalled runs` : ""}`}>
        <span className={styles.itemId}>{guide.id}</span>
        {badge > 0 ? <span className={styles.badge} title={`${badge} failed or stalled run(s) on this version`}>{badge}</span> : <span />}
        <span className={styles.itemMeta}>{guide.source} · v{guide.version} · {deliveries} deliver{deliveries === 1 ? "y" : "ies"}</span>
      </button>
    </li>
  );
}

/** The Guides section of the Skills page (spec 0003, C32, C33, C43). */
export const GuidesPanel: React.FC = () => {
  const model = useGuides();
  if (!model.root) return null;
  return (
    <section className={styles.section} aria-labelledby="guides-heading">
      <div className={styles.header}>
        <h2 id="guides-heading" className={styles.title}>Approach guides</h2>
        <p className={styles.hint}>{model.loading ? "Loading…" : `${model.views.length} guides`}</p>
      </div>
      <p className={styles.hint}>
        How a model should go about a kind of problem. Runs get them when a workflow step names one, when the monitor sees
        the run stall, or when the model loads one. A badge counts failed or stalled runs on a guide's current version.
      </p>
      {model.problems.length > 0 && (
        <Callout variant="warning">
          {model.problems.length} guide file(s) could not be read: {model.problems.join("; ")}
        </Callout>
      )}
      {model.status && <p className={styles.hint} role="status">{model.status}</p>}
      <div className={styles.layout}>
        <ul className={styles.list} aria-label="Approach guides">
          {model.views.map((view) => (
            <GuideItem key={view.guide.id} view={view} current={view.guide.id === model.selected?.id} onSelect={() => model.select(view.guide.id)} />
          ))}
        </ul>
        {model.selected ? <GuideDetail model={model} guide={model.selected}><GuideProposal model={model} guide={model.selected} /></GuideDetail> : <p className={styles.hint}>Choose a guide to see its runs and edit it.</p>}
      </div>
    </section>
  );
};
