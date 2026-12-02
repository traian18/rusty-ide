// ============================================================
// goals/goalClient.ts -- the host's goal commands (src-tauri/src/goals). The goal itself is
// rusty-core's harness-goals `Goal`, in its own snake_case; the step around it is camelCase.
// ============================================================

import { invoke } from "@tauri-apps/api/core";

import type { GoalStart } from "./goalCommand";

export type GoalStatus = "running" | "paused" | "done" | "blocked" | "cleared";
export type Verdict = "done" | "continue" | "undone" | "no_progress" | "blocked" | "budget";

export interface Goal {
  id: string;
  status: GoalStatus;
  instruction: string;
  scope: string[];
  scope_note?: string;
  targets: { min_file_health?: number; min_mean_health?: number; max_severity?: string; checks: string[]; guidelines: boolean; done_when?: string };
  /** `max_passes` is null when the goal has no pass limit. */
  budget: { max_passes: number | null; no_progress_passes: number };
  chat_id?: string;
  passes: number;
  reason?: string;
  /** Times Auto mode restarted the goal from its checkpoint after it stalled. */
  restarts?: number;
}

/** Restarts Auto mode makes of one goal (rusty-goals `MAX_AUTO_RESTARTS`). */
export const MAX_AUTO_RESTARTS = 2;

export interface GoalDecision {
  verdict: Verdict;
  status: GoalStatus;
  unmet: Array<{ target: string; detail: string }>;
  undo: boolean;
  reason: string;
  summary: string;
}

export interface GoalStep {
  goal: Goal;
  /** The next pass's message, while the goal runs. */
  prompt?: string | null;
  status: string;
  decision?: GoalDecision | null;
  undone: string[];
}

export interface PassCheckOutcome { name: string; passed: boolean; ran: boolean; summary: string }
/** A reviewer's verdict on a pass (a model call without tools that reads its diff, checks and plan). */
export interface Review { verdict: "done" | "continue" | "blocked"; reason: string; next_step?: string }
export interface PassReport {
  agent_status?: string;
  done_when_met?: boolean;
  judge_reason?: string;
  next?: string;
  plan?: Array<{ content: string; status: string }>;
  /** When present it decides done and blocked; the agent's own lines count only without it. */
  review?: Review;
  /** Files the pass changed. */
  edited?: number;
}

const now = () => new Date().toISOString();

export const goalClient = {
  create(root: string, activeRepository: string | undefined, start: GoalStart, chatId: string): Promise<GoalStep> {
    const { targets } = start;
    return invoke("goal_create", {
      root,
      activeRepository: activeRepository ?? null,
      request: {
        instruction: start.instruction,
        scope: start.scope,
        scopeNote: start.scopeNote ?? null,
        targets: { min_file_health: targets.minFileHealth, min_mean_health: targets.minMeanHealth, max_severity: targets.maxSeverity, checks: targets.checks, guidelines: targets.guidelines, done_when: targets.doneWhen },
        budget: start.maxPasses ? { max_passes: start.maxPasses, no_progress_passes: 3 } : null,
        keepBest: start.keepBest,
        chatId,
      },
      now: now(),
    });
  },

  afterPass(root: string, activeRepository: string | undefined, id: string, report: PassReport, checks: PassCheckOutcome[], touched: string[]): Promise<GoalStep> {
    return invoke("goal_after_pass", { root, activeRepository: activeRepository ?? null, id, report, checks, touched, now: now() });
  },

  /** What the running pass changed since its checkpoint, as a unified diff cut to about `maxChars`. */
  passDiff(root: string, id: string, maxChars: number): Promise<string> {
    return invoke("goal_pass_diff", { root, id, maxChars });
  },

  control(root: string, activeRepository: string | undefined, id: string, action: "pause" | "resume" | "restart" | "clear", reason?: string): Promise<GoalStep> {
    return invoke("goal_control", { root, activeRepository: activeRepository ?? null, id, action, reason: reason ?? null, now: now() });
  },

  list(root: string): Promise<GoalStep[]> {
    return invoke("goal_list", { root });
  },
};
