import { describe, expect, it, vi } from "vitest";
import { shownAdvice, supervisionHandlers, supervisionMessage, supervisorAdvisedMessage } from "./agentEvents";

describe("supervisionMessage", () => {
  it("names the counter and its value", () => {
    const text = supervisionMessage({ signal: "reads_of_one_file", key: "reads:src/a.ts", value: 12, level: "note", message: "You have read src/a.ts 12 times.", decision_point: false });
    expect(text).toBe("Supervisor (note): reads:src/a.ts reached 12.");
  });

  it("describes a decision point with its message", () => {
    const text = supervisionMessage({ signal: "todos_cancelled", key: "todos_cancelled", value: 3, level: "advise", message: "The run cancelled 3 of its 3 plan steps with 0 completed, after 9 tool calls and 0 edits.", decision_point: true });
    expect(text).toBe("Supervisor (advise): The run cancelled 3 of its 3 plan steps with 0 completed, after 9 tool calls and 0 edits.");
  });
});

describe("supervisor advice", () => {
  it("logs every verdict and shows only the ones that change the run", () => {
    const advice = { signal: "final_answer", verdict: "steer" as const, message: "Split the parser.", blocking: true };
    expect(supervisorAdvisedMessage(advice)).toBe("Supervisor review at the final answer: steer — Split the parser.");
    expect(supervisorAdvisedMessage({ ...advice, signal: "error_streak", verdict: "on_track", message: "", blocking: false }))
      .toBe("Supervisor review on error_streak: on_track");
    expect(shownAdvice(advice)).toBe("steer");
    expect(shownAdvice({ ...advice, verdict: "on_track" })).toBeUndefined();
    expect(shownAdvice({ ...advice, verdict: "error" })).toBeUndefined();
    expect(shownAdvice({ ...advice, verdict: "decide" })).toBe("decide");
  });
});

describe("supervisionHandlers", () => {
  it("logs a review and shows a steer in the chat, but not an on_track", () => {
    const log = vi.fn();
    const show = vi.fn();
    const handlers = supervisionHandlers(log, show);
    const envelope = {} as never;
    handlers.SupervisorAdvised!({ signal: "error_streak", verdict: "on_track", message: "", blocking: false }, envelope);
    handlers.SupervisorAdvised!({ signal: "final_answer", verdict: "replan", message: "Two steps.", blocking: true }, envelope);
    expect(log).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith({ kind: "supervisor", verdict: "replan", message: "Two steps.", blocking: true, signal: "final_answer" });
  });
});
