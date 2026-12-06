import { describe, expect, it, vi } from "vitest";
import { asksForImplementation, isDocumentation, withImplementationCheck } from "./implementationGate";
import type { HostToolHandler } from "../CoreHarness";

const GATE = { check: "implementation" };

function wrapped(message: string, files: string[]) {
  const todos = vi.fn<HostToolHandler>(async () => ({ ok: true, output: "todos" }));
  return { todos, handler: withImplementationCheck(todos, message, new Set(files)) };
}

const call = (handler: HostToolHandler, args: unknown) => (handler as (...a: unknown[]) => ReturnType<HostToolHandler>)(args, new AbortController().signal, undefined, undefined);

describe("asksForImplementation", () => {
  it("recognises requests to build", () => {
    for (const message of ["We will not be using specs, so please finish the implementation", "ok let's implement Phase 0", "Implement the design in docs/README.md", "implement the plan", "build it", "code this up"]) {
      expect(asksForImplementation(message), message).toBe(true);
    }
  });

  it("leaves plans, reviews, questions of approach and 'not yet' alone", () => {
    for (const message of ["Let's start with a backend implementation plan", "write a plan to implement the backend", "review the implementation", "how would you implement the cache?", "don't implement it yet, just look", "what is left of B0", ""]) {
      expect(asksForImplementation(message), message).toBe(false);
    }
  });
});

describe("isDocumentation", () => {
  it("counts prose and anything under a docs folder as documentation", () => {
    expect(isDocumentation("docs/time-tracking/openapi.yaml")).toBe(true);
    expect(isDocumentation("docs/time-tracking/B0-status.md")).toBe(true);
    expect(isDocumentation("README.md")).toBe(true);
    expect(isDocumentation(".rusty/specs/changes/0001/tasks.md")).toBe(true);
    expect(isDocumentation("wbc-core-service-api/src/main/java/App.java")).toBe(false);
    expect(isDocumentation("exxora-infra/liquibase/changelog/015.xml")).toBe(false);
  });
});

describe("withImplementationCheck", () => {
  it("passes every other call to the task list", async () => {
    const { todos, handler } = wrapped("implement it", []);
    await call(handler, { todos: [] });
    await call(handler, undefined);
    expect(todos).toHaveBeenCalledTimes(2);
  });

  it("fails once when a request to implement changed only documentation, then lets the run end", async () => {
    const { todos, handler } = wrapped("please finish the implementation", ["docs/time-tracking/openapi.yaml", "docs/time-tracking/B0-status.md"]);
    const first = await call(handler, GATE);
    expect(first.ok).toBe(false);
    expect(first.ok ? "" : first.error).toContain("you changed only documentation (docs/time-tracking/openapi.yaml");
    expect((await call(handler, GATE)).ok).toBe(true);
    expect(todos).not.toHaveBeenCalled();
  });

  it("fails when a request to implement changed nothing", async () => {
    const result = await call(wrapped("implement Phase 1", []).handler, GATE);
    expect(result.ok ? "" : result.error).toContain("you changed no files");
  });

  it("passes when code changed or the request was not to implement", async () => {
    expect((await call(wrapped("implement it", ["docs/a.md", "src/main/java/A.java"]).handler, GATE)).ok).toBe(true);
    expect((await call(wrapped("Let's start with a backend implementation plan", ["docs/plan.md"]).handler, GATE)).ok).toBe(true);
  });
});
