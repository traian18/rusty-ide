// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../store", () => ({
  useWorkspaceStore: (selector: (state: { rootPath: string }) => unknown) => selector({ rootPath: "/ws" }),
}));
vi.mock("../../approaches", () => ({
  onGuidesChanged: () => () => {},
  approachesClient: {
    list: vi.fn(async () => ({
      guides: [
        { id: "debug-failing-check", use_when: "a check keeps failing" },
        { id: "refactor-safely", use_when: "a method is too long" },
      ],
      problems: [],
    })),
  },
}));

import { WorkflowInspector } from "./WorkflowInspector";
import { BUILTIN_WORKFLOW } from "../../../test/fakeWorkflowCatalog";
import { unknownGuideIssues, type JsonObject } from "../model";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let saved: JsonObject;
afterEach(() => { act(() => root?.unmount()); host?.remove(); });

async function mount(workflow: JsonObject) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  function Editor() {
    const [value, setValue] = useState(workflow);
    saved = value;
    return <WorkflowInspector workflow={value} selection={{ kind: "step", id: "build" }} issues={[]} profileIds={["plan", "build"]}
      onChange={setValue} onSelect={() => {}} onDrill={() => {}} />;
  }
  await act(async () => root.render(<Editor />));
}

const withGuides = (ids: string[]): JsonObject => ({
  ...BUILTIN_WORKFLOW,
  nodes: (BUILTIN_WORKFLOW.nodes as JsonObject[]).map((node) => node.id === "build" ? { ...node, config: { ...(node.config as JsonObject), approaches: ids } } : node),
});

describe("approach guides on a workflow step (T20)", () => {
  it("picks guides from the workspace's list and shows ids no guide has", async () => {
    await mount(withGuides(["made-up"]));
    const list = host.querySelector('[data-testid="step-approaches"]')!;
    expect(list.textContent).toContain("debug-failing-check");
    expect(list.textContent).toContain("made-up (no guide has this id)");
    const box = [...list.querySelectorAll("label")].find((label) => label.textContent?.trim().startsWith("debug-failing-check"))!.querySelector("input")!;
    act(() => box.click());
    const build = (saved.nodes as JsonObject[]).find((node) => node.id === "build")!;
    expect((build.config as JsonObject).approaches).toEqual(["made-up", "debug-failing-check"]);
  });

  it("warns, without blocking, on ids no guide has", () => {
    const issues = unknownGuideIssues(withGuides(["debug-failing-check", "made-up"]), new Set(["debug-failing-check"]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "unknown_approach_guide", blocking: false });
    expect(issues[0].path).toMatch(/^nodes\[\d+\]\.config\.approaches$/);
    expect(issues[0].message).toContain("made-up");
  });
});
