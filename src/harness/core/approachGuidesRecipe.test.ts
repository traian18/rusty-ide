import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withApproachGuides, type SessionRecipe } from "./SessionRecipe";
import { RunApproaches } from "./run/runApproaches";
import {
  APPROACH_GUIDE_DEFAULTS,
  approachSettingsWire,
  loadApproachGuideSettings,
  normalizeApproachGuideSettings,
  saveApproachGuideSettings,
} from "../../features/settings";

const base: SessionRecipe = { workspace: { root: "/ws" } as SessionRecipe["workspace"], integration: "openai" };

describe("approach guide recipe (T13)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists bundled and workspace guides and sends the default bounds", () => {
    const recipe = withApproachGuides(base);
    expect(recipe.skills).toEqual({ include_bundled: true, include_workspace_dir: true, layers: [], languages: [] });
    expect(recipe.approaches).toEqual({ host_delivery: true, max_host_deliveries: 3, max_tokens: 3000, host_find: false });
  });

  it("keeps a recipe's own skills and approaches", () => {
    const recipe = withApproachGuides({ ...base, skills: { include_workspace_dir: false }, approaches: { host_delivery: false } });
    expect(recipe.skills).toEqual({ include_workspace_dir: false });
    expect(recipe.approaches).toEqual({ host_delivery: false });
  });

  it("sends the saved settings", () => {
    saveApproachGuideSettings({ hostDelivery: false, maxHostDeliveries: 1, maxTokens: 800, useHelper: true });
    expect(withApproachGuides(base).approaches).toEqual({ host_delivery: false, max_host_deliveries: 1, max_tokens: 800, host_find: true });
  });

  it("falls back to the defaults for broken or out-of-range values", () => {
    localStorage.setItem("rusty.approachGuides", "{not json");
    expect(loadApproachGuideSettings()).toEqual(APPROACH_GUIDE_DEFAULTS);
    expect(normalizeApproachGuideSettings({ maxHostDeliveries: -4, maxTokens: Number.NaN, hostDelivery: "yes" })).toEqual({
      ...APPROACH_GUIDE_DEFAULTS,
      maxHostDeliveries: 0,
    });
    expect(approachSettingsWire(APPROACH_GUIDE_DEFAULTS).max_tokens).toBe(3000);
  });
});

describe("the helper approach.find (T16)", () => {
  it("is offered as a host tool only with the helper on", () => {
    const off = withApproachGuides(base, { ...APPROACH_GUIDE_DEFAULTS, useHelper: false });
    expect(off.host_tools?.some((tool) => tool.name === "approach.find")).toBeFalsy();
    const on = withApproachGuides(base, { ...APPROACH_GUIDE_DEFAULTS, useHelper: true });
    expect(on.approaches?.host_find).toBe(true);
    expect(on.host_tools?.filter((tool) => tool.name === "approach.find")).toHaveLength(1);
    expect(withApproachGuides(on, { ...APPROACH_GUIDE_DEFAULTS, useHelper: true }).host_tools?.filter((tool) => tool.name === "approach.find")).toHaveLength(1);
  });
});

describe("which runs get guides", () => {
  it("agent chat and workflow nodes do; single-turn capabilities do not", () => {
    const recipeFor = (capability: string) => new RunApproaches(() => "run", () => ({}), () => capability).recipe(base);
    expect(recipeFor("agent_chat").approaches).toBeDefined();
    expect(recipeFor("execute_node").skills?.include_bundled).toBe(true);
    for (const capability of ["inline_chat", "generate_skill", "wiki_page", "author_guide"]) {
      expect(recipeFor(capability)).toEqual(base);
    }
  });
});
