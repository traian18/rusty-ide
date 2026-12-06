import { Field } from "../../../lib/ui";
import { stepApproaches } from "../model";
import styles from "./Behaviors.module.css";
import { useGuideCatalog } from "./useGuideCatalog";
import type { StepInspectorModel } from "./useStepInspector";

/** The approach guides a step hands its agent with its instructions (spec 0003, C41, C15). */
export function StepGuidesField({ model }: { model: StepInspectorModel }) {
  const guides = useGuideCatalog();
  const chosen = stepApproaches(model.step);
  const known = new Set((guides ?? []).map((guide) => guide.id));
  const missing = guides ? chosen.filter((id) => !known.has(id)) : [];
  const toggle = (id: string, on: boolean) => {
    const next = on ? [...chosen, id] : chosen.filter((other) => other !== id);
    model.setConfig("approaches", next.length ? next : undefined);
  };
  return (
    <Field
      id={model.field("approaches")}
      label="Approach guides"
      hint="Given to the step's agent with its instructions, outside the run's guide budget. Pick guides for how the step should go about its work (debugging, refactoring, …)."
    >
      <div data-testid="step-approaches">
        {guides === undefined ? <p className={styles.muted}>Loading guides…</p> : null}
        {guides?.length === 0 ? <p className={styles.muted}>No approach guides in this workspace.</p> : null}
        {(guides ?? []).map((guide) => (
          <label key={guide.id} style={{ display: "block" }} title={guide.use_when}>
            <input type="checkbox" checked={chosen.includes(guide.id)} onChange={(e) => toggle(guide.id, e.target.checked)} />{" "}
            {guide.id} <span className={styles.muted}>— {guide.use_when}</span>
          </label>
        ))}
        {missing.map((id) => (
          <label key={id} style={{ display: "block" }}>
            <input type="checkbox" checked onChange={() => toggle(id, false)} />{" "}
            {id} <span className={styles.muted}>(no guide has this id)</span>
          </label>
        ))}
      </div>
    </Field>
  );
}
