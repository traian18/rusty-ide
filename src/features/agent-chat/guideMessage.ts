// How the chat words an approach guide the harness handed to the model: a folded item of its
// own (role "system", phase "guide"), so it is never sent back to a model as chat history.

import type { CommonEvent } from "../../harness/contract";

type GuideEvent = Extract<CommonEvent, { kind: "approach_guide" }>;

const TRIGGERS: Record<string, string> = {
  step: "named by the workflow step",
  signal: "the run monitor saw",
  guideline: "a guideline broke again",
  task: "the request matched",
  helper: "picked by the helper model",
  model: "loaded by the model",
};

const WITHHELD: Record<string, string> = {
  budget: "this run's guide budget is used",
  out_of_scope: "it does not apply to these files",
  unknown_id: "no guide has this id",
};

/** The folded item's title: "Guide: <id> · <trigger>". */
export function guideTitle(guide: { id: string; trigger: string; withheld?: string }): string {
  return `Guide: ${guide.id} · ${guide.trigger}${guide.withheld ? " · withheld" : ""}`;
}

/** Why the guide came (or did not), in words. */
export function guideReason(guide: { trigger: string; detail: string; withheld?: string }): string {
  const why = TRIGGERS[guide.trigger] ?? guide.trigger;
  const reason = guide.detail ? `${why}: ${guide.detail}` : why;
  if (!guide.withheld) return reason;
  return `Matched (${reason}) but not handed over: ${WITHHELD[guide.withheld] ?? guide.withheld}.`;
}

/** The text a guide message keeps: what the model received, or why nothing was sent. */
export function guideMessageText(event: GuideEvent): string {
  return event.text?.trim() || guideReason(event);
}
