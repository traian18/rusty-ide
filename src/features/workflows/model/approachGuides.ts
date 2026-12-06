// The approach guides an agent step names (`config.approaches`, spec 0003 R11): reading them and
// warning on ids no guide in the workspace has (C15). Warnings never block a save: a guide may be
// added later, and the run reports an unknown id as withheld.

import { isObject, type Issue, type JsonObject } from "./shared";
import { stepsOf } from "./workflows";

export function stepApproaches(step: JsonObject): string[] {
  const config = isObject(step.config) ? step.config : {};
  return Array.isArray(config.approaches) ? config.approaches.filter((id): id is string => typeof id === "string") : [];
}

/** One warning per agent step and guide id that `known` lacks. */
export function unknownGuideIssues(workflow: JsonObject, known: ReadonlySet<string>): Issue[] {
  return stepsOf(workflow).flatMap((step, index) => {
    if (step.type !== "agent") return [];
    return stepApproaches(step).filter((id) => !known.has(id)).map((id) => ({
      path: `nodes[${index}].config.approaches`,
      code: "unknown_approach_guide",
      message: `No approach guide has the id "${id}"; the step runs without it. Add the guide or remove the id.`,
      blocking: false,
    }));
  });
}
