import React from "react";
import {
  APPROACH_GUIDE_DEFAULTS,
  loadApproachGuideSettings,
  saveApproachGuideSettings,
  type ApproachGuideSettings as Settings,
} from "../service/approachGuideSettings";
import styles from "./SecretShieldSettings.module.css";
import rows from "./ApproachGuideSettings.module.css";

/** Approach guide delivery: on/off, the per-run budget and the helper model for `approach.find`. */
export const ApproachGuideSettings: React.FC = () => {
  const [settings, setSettings] = React.useState<Settings>(loadApproachGuideSettings);
  const update = (patch: Partial<Settings>) => setSettings(saveApproachGuideSettings({ ...settings, ...patch }));
  const number = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));

  return (
    <section aria-labelledby="approach-guides-heading" className={styles.settings}>
      <div className={styles.header}>
        <div>
          <p className={styles.kicker}>HOW TO GO ABOUT A PROBLEM</p>
          <h3 id="approach-guides-heading">Approach guides</h3>
        </div>
      </div>
      <p className={styles.description}>
        Guides are skills with <code>kind: approach</code> in the bundled, user, workspace and repository skills folders.
        Every model sees the catalog and can load one by id. With host delivery on, the IDE also hands a guide over when a
        workflow step names it, when the run stalls on failing checks, or when the same guideline is broken twice.
      </p>
      <label className={rows.row}>
        Host delivery
        <input
          type="checkbox"
          checked={settings.hostDelivery}
          onChange={(event) => update({ hostDelivery: event.target.checked })}
        />
      </label>
      <label className={rows.row}>
        Guides handed over per run
        <input
          type="number"
          min={0}
          max={20}
          disabled={!settings.hostDelivery}
          value={settings.maxHostDeliveries}
          onChange={(event) => update({ maxHostDeliveries: number(event.target.value) })}
        />
      </label>
      <label className={rows.row}>
        Guide tokens per run
        <input
          type="number"
          min={0}
          max={50000}
          step={500}
          disabled={!settings.hostDelivery}
          value={settings.maxTokens}
          onChange={(event) => update({ maxTokens: number(event.target.value) })}
        />
      </label>
      <label className={rows.row}>
        Find guides with the smart tools model
        <input
          type="checkbox"
          checked={settings.useHelper}
          onChange={(event) => update({ useHelper: event.target.checked })}
        />
      </label>
      <p className={styles.note}>
        Defaults: host delivery on, {APPROACH_GUIDE_DEFAULTS.maxHostDeliveries} guides and{" "}
        {APPROACH_GUIDE_DEFAULTS.maxTokens.toLocaleString()} tokens per agent per run. Guides a workflow step names do not
        count against the budget. Changes apply to the next run.
      </p>
    </section>
  );
};
