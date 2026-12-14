import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import type { RunHost } from "../../../contract";
import { resetCheckHistory, recordDuration } from "../../checkHistory";
import { CheckEvidenceLedger } from "../../checkEvidence";
import tsc from "../../__fixtures__/checks/tsc.txt?raw";
import { APPLY_CHANGES_TOOL, applyChangesTool, changedPathsOf, planChanges } from "./index";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const invokeMock = vi.mocked(invoke);
const signal = new AbortController().signal;

interface Run { exit_code: number | null; output: string; timed_out: boolean }
type Tree = Record<string, string>;

/** The nested listing `list_directory` would return for `tree`. */
function listingFor(tree: Tree) {
  interface Node { name: string; path: string; is_dir: boolean; children?: Node[] }
  const root: Node = { name: "", path: "/ws", is_dir: true, children: [] };
  for (const file of Object.keys(tree)) {
    let current = root;
    file.split("/").forEach((part, index, parts) => {
      const isFile = index === parts.length - 1;
      let next = current.children?.find((child) => child.name === part);
      if (!next) {
        next = { name: part, path: `${current.path}/${part}`, is_dir: !isFile, children: isFile ? undefined : [] };
        current.children?.push(next);
      }
      current = next;
    });
  }
  return { entries: root.children, truncated: false };
}

/** A workspace in memory, commands answered from `runs`, every command allowed unless `decisions` says otherwise. */
function setup(initial: Tree, runs: Run[] = [], options: { canCheck?: boolean; decisions?: string[]; failWrite?: string } = {}) {
  const tree: Tree = { ...initial };
  const executed: Record<string, unknown>[] = [];
  const queue = [...runs];
  invokeMock.mockImplementation(async (command: string, args?: unknown) => {
    if (command === "list_directory") return listingFor(tree);
    if (command === "check_external_path") return { exists: false };
    if (command === "run_shell_command") {
      executed.push(args as Record<string, unknown>);
      return queue.shift() ?? { exit_code: 0, output: "", timed_out: false };
    }
    throw new Error(`unexpected command ${command}`);
  });
  const decisions = [...(options.decisions ?? [])];
  const host = {
    readFile: vi.fn(async (path: string) => {
      const relative = path.replace(/^\/ws\//, "");
      if (!(relative in tree)) throw new Error(`File not found: ${path}`);
      return tree[relative];
    }),
    writeFile: vi.fn(async (path: string, content: string) => {
      const relative = path.replace(/^\/ws\//, "");
      if (relative === options.failWrite) throw new Error("disk full");
      tree[relative] = content;
    }),
    requestPermission: vi.fn(async () => (decisions.shift() ?? "allow_once") as "allow_once" | "deny"),
  } as unknown as RunHost;
  const evidence = new CheckEvidenceLedger(async () => JSON.stringify(tree));
  const modifiedFiles = new Set<string>();
  const tool = applyChangesTool({
    workspaceRoot: "/ws",
    host,
    modifiedFiles,
    checks: { workspaceRoot: "/ws", sessionId: "tab-1", host, onEvent: vi.fn(), evidence },
    canCheck: options.canCheck ?? true,
  });
  return { tool, tree, executed, host, modifiedFiles, evidence };
}

const pkg = JSON.stringify({ scripts: { typecheck: "tsc --noEmit", test: "vitest run" } });
const project: Tree = {
  "ide/package.json": pkg,
  "ide/src/a.ts": "const a: number = 1;\nconst b = 2;\nexport { a, b };\n",
  "ide/src/b.ts": "export const c = 3;\n",
};

const text = (outcome: Awaited<ReturnType<ReturnType<typeof applyChangesTool>>>) => String(outcome.ok ? outcome.output : outcome.error);

describe("apply_changes", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    resetCheckHistory();
  });

  it("applies every edit, runs the project's typecheck once, and says so in hints", async () => {
    const { tool, tree, executed, modifiedFiles } = setup(project);
    const outcome = await tool({
      edits: [
        { path: "ide/src/a.ts", old_string: "const b = 2;", new_string: "const b = 20;" },
        { path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 30" },
        { path: "ide/src/a.ts", old_string: "b = 20", new_string: "b = 21" },
      ],
    }, signal);

    expect(outcome.ok).toBe(true);
    expect(tree["ide/src/a.ts"]).toContain("const b = 21;");
    expect(tree["ide/src/b.ts"]).toBe("export const c = 30;\n");
    expect(text(outcome)).toMatch(/^APPLIED 3 edits in 2 files \(kept\): ide\/src\/a\.ts, ide\/src\/b\.ts\.\nCHECK typecheck \(ide\): PASSED/);
    expect(executed).toEqual([expect.objectContaining({ program: "npm", args: ["run", "typecheck"], cwd: "/ws/ide" })]);
    expect([...modifiedFiles]).toEqual(["/ws/ide/src/a.ts", "/ws/ide/src/b.ts"]);
    expect(outcome.hints).toEqual([
      { kind: "files_changed", paths: ["ide/src/a.ts", "ide/src/b.ts"] },
      { kind: "check_ran", check: "typecheck", passed: true },
    ]);
  });

  it("writes nothing when one edit does not apply, and names it", async () => {
    const { tool, tree, executed, host } = setup(project);
    const outcome = await tool({
      edits: [
        { path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 30" },
        { path: "ide/src/a.ts", old_string: "not in the file", new_string: "x" },
      ],
    }, signal);

    expect(outcome.ok).toBe(false);
    expect(text(outcome)).toMatch(/^Nothing was written\. edits\[1\] \(ide\/src\/a\.ts\): /);
    expect(tree["ide/src/b.ts"]).toBe("export const c = 3;\n");
    expect(host.writeFile).not.toHaveBeenCalled();
    expect(executed).toEqual([]);
    expect(outcome.hints).toBeUndefined();
  });

  it("keeps the edits when the check fails, and shows the errors in the changed file with their lines", async () => {
    const { tool, tree } = setup(project, [{ exit_code: 2, output: tsc, timed_out: false }]);
    const outcome = await tool({ edits: [{ path: "ide/src/a.ts", old_string: "const a: number = 1;", new_string: "const a: number = \"1\";" }] }, signal);

    expect(outcome.ok).toBe(false);
    expect(tree["ide/src/a.ts"]).toContain("\"1\"");
    const body = text(outcome);
    expect(body).toContain("APPLIED 1 edit in 1 file (kept): ide/src/a.ts.");
    expect(body).toContain("CHECK typecheck (ide): FAILED");
    expect(body).toContain("Errors in the files you changed (3):");
    expect(body).toContain("ide/src/a.ts:1: [TS2322] Type 'string' is not assignable to type 'number'.");
    expect(body).toContain("  > 1 | const a: number = \"1\";");
    expect(body).toContain("Your edits were kept.");
    expect(body).toContain("typecheck for ide: FAILED");
    expect(outcome.hints).toEqual([
      { kind: "files_changed", paths: ["ide/src/a.ts"] },
      { kind: "check_ran", check: "typecheck", passed: false },
    ]);
  });

  it("creates a file from content, and refuses to replace one with content unless asked", async () => {
    const { tool, tree } = setup(project);
    const created = await tool({ edits: [{ path: "ide/src/new.ts", content: "export const n = 1;\n" }] }, signal);
    expect(created.ok).toBe(true);
    expect(tree["ide/src/new.ts"]).toBe("export const n = 1;\n");

    const refused = await tool({ edits: [{ path: "ide/src/b.ts", content: "replaced\n" }] }, signal);
    expect(refused.ok).toBe(false);
    expect(text(refused)).toContain("set overwrite to true");
    expect(tree["ide/src/b.ts"]).toBe("export const c = 3;\n");

    const replaced = await tool({ edits: [{ path: "ide/src/b.ts", content: "replaced\n", overwrite: true }] }, signal);
    expect(replaced.ok).toBe(true);
    expect(tree["ide/src/b.ts"]).toBe("replaced\n");
  });

  it("runs no check for documentation-only changes, or where commands are not allowed", async () => {
    const docs = setup({ ...project, "ide/README.md": "# ide\n" });
    const outcome = await docs.tool({ edits: [{ path: "ide/README.md", old_string: "# ide", new_string: "# The IDE" }] }, signal);
    expect(outcome.ok).toBe(true);
    expect(text(outcome)).toContain("No check ran: only documentation or data files changed.");
    expect(docs.executed).toEqual([]);
    expect(outcome.hints).toEqual([{ kind: "files_changed", paths: ["ide/README.md"] }]);

    const locked = setup(project, [], { canCheck: false });
    const edited = await locked.tool({ edits: [{ path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 4" }] }, signal);
    expect(edited.ok).toBe(true);
    expect(text(edited)).toContain("No check ran: this step may not run commands.");
    expect(locked.executed).toEqual([]);
  });

  it("leaves a check that took long last time to run_check", async () => {
    recordDuration({ workspaceRoot: "/ws", project: "ide", check: "typecheck" }, 5 * 60_000);
    const { tool, executed } = setup(project);
    const outcome = await tool({ edits: [{ path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 4" }] }, signal);
    expect(outcome.ok).toBe(true);
    expect(text(outcome)).toContain("was not run: it took 5m00s last time");
    expect(executed).toEqual([]);
  });

  it("keeps the edits and says so when the user refuses the check command", async () => {
    const { tool, tree, executed } = setup(project, [], { decisions: ["deny"] });
    const outcome = await tool({ edits: [{ path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 4" }] }, signal);
    expect(outcome.ok).toBe(true);
    expect(tree["ide/src/b.ts"]).toBe("export const c = 4;\n");
    expect(text(outcome)).toContain("CHECK typecheck (ide): NOT RUN (the command was refused)");
    expect(executed).toEqual([]);
    expect(outcome.hints).toEqual([{ kind: "files_changed", paths: ["ide/src/b.ts"] }]);
  });

  it("puts back what it wrote when a later write fails", async () => {
    const { tool, tree } = setup(project, [], { failWrite: "ide/src/b.ts" });
    const outcome = await tool({
      edits: [
        { path: "ide/src/a.ts", old_string: "const b = 2;", new_string: "const b = 3;" },
        { path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 4" },
      ],
    }, signal);
    expect(outcome.ok).toBe(false);
    expect(text(outcome)).toContain("Writing ide/src/b.ts failed: disk full. Files written before it were put back as they were.");
    expect(tree["ide/src/a.ts"]).toBe(project["ide/src/a.ts"]);
  });

  it("rejects test filters without check: test, and an unknown check, before writing", async () => {
    const { tool, host } = setup(project);
    expect(text(await tool({ edits: [{ path: "ide/src/b.ts", content: "x", overwrite: true }], test_name: "adds" }, signal))).toContain("only apply to check: test");
    expect(text(await tool({ edits: [{ path: "ide/src/b.ts", content: "x", overwrite: true }], check: "deploy" }, signal))).toContain("check must be one of");
    expect(host.writeFile).not.toHaveBeenCalled();
  });

  it("reports edits that were already made as nothing to change", async () => {
    const { tool, executed } = setup(project);
    const outcome = await tool({ edits: [{ path: "ide/src/b.ts", old_string: "c = 3", new_string: "c = 3" }] }, signal);
    expect(outcome.ok).toBe(true);
    expect(text(outcome)).toBe("Nothing to change: the edit had already been made.");
    expect(outcome.hints).toEqual([{ kind: "files_changed", paths: [] }]);
    expect(executed).toEqual([]);
  });
});

describe("planChanges and changedPathsOf", () => {
  it("plans edits in order without writing, for the risk review", async () => {
    const host = { readFile: vi.fn(async () => "one\ntwo\n") } as unknown as RunHost;
    const plan = await planChanges("/ws", host, { edits: [
      { path: "a.txt", old_string: "one", new_string: "1" },
      { path: "a.txt", old_string: "two", new_string: "2" },
    ] }, signal);
    expect(plan).toEqual({ ok: true, applied: 2, already: 0, files: [expect.objectContaining({ path: "a.txt", target: "/ws/a.txt", previous: "one\ntwo\n", next: "1\n2\n", edits: 2 })] });
    expect(host.readFile).toHaveBeenCalledTimes(1);
  });

  it("names each file once, in order", () => {
    expect(changedPathsOf({ edits: [{ path: "b.ts" }, { path: " a.ts " }, { path: "b.ts" }, {}] })).toEqual(["b.ts", "a.ts"]);
    expect(changedPathsOf({})).toEqual([]);
  });

  it("is offered with an edits list and the check choices", () => {
    const schema = APPLY_CHANGES_TOOL.input_schema as { required: string[]; properties: { check: { enum: string[] } } };
    expect(schema.required).toEqual(["edits"]);
    expect(schema.properties.check.enum).toEqual(["auto", "typecheck", "lint", "build", "test"]);
  });
});

describe("apply_changes results", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    resetCheckHistory();
  });

  const long = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n");

  it("shows the lines its edits left: a block for each part of a file it changed, and a created file by its size", async () => {
    const { tool } = setup({ ...project, "ide/src/long.ts": long });
    const outcome = await tool({
      edits: [
        { path: "ide/src/long.ts", old_string: "line 2\n", new_string: "changed 2\n" },
        { path: "ide/src/long.ts", old_string: "line 35\n", new_string: "changed 35\nadded 35b\n" },
        { path: "ide/src/new.ts", content: "export const n = 1;\n" },
      ],
    }, signal);

    const body = text(outcome);
    expect(body).toContain("ide/src/long.ts lines 1-5 (the file has 41 lines) now read:\n1: line 1\n2: changed 2\n3: line 3");
    expect(body).toContain("ide/src/long.ts lines 32-39 (the file has 41 lines) now read:\n32: line 32");
    expect(body).toContain("35: changed 35\n36: added 35b\n37: line 36");
    expect(body).not.toContain("20: line 20");
    expect(body).toContain("ide/src/new.ts: created, 2 lines.");
  });

  it("marks each error new or already failing at the check's last run, and counts the fixed ones", async () => {
    const later = [
      "src/a.ts(3,22): error TS2307: Cannot find module './missing' or its corresponding type declarations.",
      "src/a.ts(2,5): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
    ].join("\n");
    const { tool } = setup(project, [
      { exit_code: 2, output: tsc, timed_out: false },
      { exit_code: 2, output: later, timed_out: false },
      { exit_code: 0, output: "", timed_out: false },
    ]);

    const first = text(await tool({ edits: [{ path: "ide/src/a.ts", old_string: "const b = 2;", new_string: "const b = 3;" }] }, signal));
    expect(first).toContain("CHECK typecheck (ide): FAILED\n");
    expect(first).not.toContain("(new)");

    const second = text(await tool({ edits: [{ path: "ide/src/a.ts", old_string: "const b = 3;", new_string: "const b = 4;" }] }, signal));
    expect(second).toContain("CHECK typecheck (ide): FAILED (errors: 1 new, 1 already failing at the last typecheck run, 2 fixed since)");
    expect(second).toMatch(/ide\/src\/a\.ts:3: \[TS2307\] Cannot find module .*\(already failing before this call\)/);
    expect(second).toMatch(/ide\/src\/a\.ts:2: \[TS2345\] Argument of type .*\(new\)/);

    const third = text(await tool({ edits: [{ path: "ide/src/a.ts", old_string: "const b = 4;", new_string: "const b = 5;" }] }, signal));
    expect(third).toContain("CHECK typecheck (ide): PASSED (the 2 errors of the last typecheck run are fixed)");
  });

  it("runs only the test file a test check's call changed, and says the full tests are still to run", async () => {
    const { tool, executed } = setup({ ...project, "ide/src/a.test.ts": "it('a', () => {});\n" }, [
      { exit_code: 0, output: " Test Files  1 passed (1)\n      Tests  2 passed (2)", timed_out: false },
    ]);
    const outcome = await tool({
      check: "test",
      edits: [
        { path: "ide/src/a.ts", old_string: "const b = 2;", new_string: "const b = 3;" },
        { path: "ide/src/a.test.ts", old_string: "it('a'", new_string: "it('a2'" },
      ],
    }, signal);

    expect(executed).toEqual([expect.objectContaining({ args: expect.arrayContaining(["src/a.test.ts"]) })]);
    expect(text(outcome)).toContain("CHECK test (ide, only ide/src/a.test.ts, the test file you changed): PASSED");
    expect(text(outcome)).toContain("run all the tests with run_check");
    expect(outcome.hints).toContainEqual({ kind: "check_ran", check: "test", passed: true, narrowed: true });
  });

  it("runs only the changed test class of a Maven project", async () => {
    const { tool, executed } = setup({ "api/pom.xml": "", "api/mvnw": "", "api/src/test/java/com/x/AppTest.java": "class AppTest {}\n" });
    const outcome = await tool({ check: "test", edits: [{ path: "api/src/test/java/com/x/AppTest.java", old_string: "class AppTest {}", new_string: "class AppTest { }" }] }, signal);

    expect(executed).toEqual([expect.objectContaining({ program: "./mvnw", args: expect.arrayContaining(["test", "-Dtest=AppTest"]) })]);
    expect(text(outcome)).toContain("CHECK test (api, only api/src/test/java/com/x/AppTest.java, the test file you changed): PASSED");
    expect(outcome.hints).toContainEqual({ kind: "check_ran", check: "test", passed: true, narrowed: true });
  });

  it("runs all the tests when the runner cannot run one file", async () => {
    const { tool, executed } = setup({ "web/package.json": JSON.stringify({ scripts: { test: "mocha" } }), "web/src/a.test.js": "it('a');\n" });
    const outcome = await tool({ check: "test", edits: [{ path: "web/src/a.test.js", old_string: "it('a')", new_string: "it('a2')" }] }, signal);

    expect(executed).toHaveLength(1);
    expect(executed[0].args).not.toContain("src/a.test.js");
    expect(text(outcome)).toContain("CHECK test (web): PASSED");
    expect(outcome.hints).toContainEqual({ kind: "check_ran", check: "test", passed: true });
  });

  it("runs the auto check when asked to skip it, and says why", async () => {
    const { tool, executed } = setup(project);
    const outcome = await tool({ check: "none", edits: [{ path: "ide/src/a.ts", old_string: "const b = 2;", new_string: "const b = 3;" }] }, signal);

    expect(executed).toEqual([expect.objectContaining({ args: expect.arrayContaining(["typecheck"]) })]);
    expect(text(outcome)).toContain("check \"none\" is not an option, so the auto check ran");
    expect(text(outcome)).toContain("CHECK typecheck (ide): PASSED");
  });
});
