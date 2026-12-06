import { beforeEach, describe, expect, it, vi } from "vitest";

const auto = vi.hoisted(() => ({ on: false, listeners: new Set<(on: boolean) => void>() }));
vi.mock("../../autoMode", () => ({
  isAutoMode: () => auto.on,
  onAutoMode: (listener: (on: boolean) => void) => {
    auto.listeners.add(listener);
    return () => auto.listeners.delete(listener);
  },
}));

import { followAutoMode, withAutoMode, withoutAutoMode } from "./autoModeFlag";
import { recipeKey } from "./conversation";
import type { SessionRecipe } from "../SessionRecipe";

const recipe: SessionRecipe = { workspace: { root: "/ws" }, integration: "anthropic", execution_params: { model: "m", provider_options: { anthropic: { top_p: 1 } } } };

function toggle(on: boolean): void {
  auto.on = on;
  for (const listener of [...auto.listeners]) listener(on);
}

beforeEach(() => {
  auto.on = false;
  auto.listeners.clear();
});

describe("withAutoMode", () => {
  it("sets the flag under rusty and keeps the other provider options", () => {
    expect(withAutoMode(recipe, false, true).execution_params).toEqual({
      model: "m",
      provider_options: { anthropic: { top_p: 1 }, rusty: { auto_mode: true } },
    });
  });

  it("leaves a workflow's recipe as it is", () => {
    expect(withAutoMode(recipe, true, true)).toBe(recipe);
  });

  it("is left out of the reuse key, so toggling keeps the session", () => {
    expect(recipeKey(withAutoMode(recipe, false, true))).toBe(recipeKey(withAutoMode(recipe, false, false)));
    expect(withoutAutoMode(withAutoMode(recipe, false, true))).toEqual(recipe);
    const traced = withAutoMode({ ...recipe, execution_params: { provider_options: { rusty: { trace_model_requests: true } } } }, false, true);
    expect(withoutAutoMode(traced).execution_params).toEqual({ provider_options: { rusty: { trace_model_requests: true } } });
  });
});

describe("followAutoMode", () => {
  it("tells a kept session at once, then follows every toggle until the run ends", () => {
    auto.on = true;
    const configure = vi.fn(() => Promise.resolve());
    const controller = new AbortController();
    followAutoMode({ recipe: withAutoMode(recipe, false, false), continued: true, configure, signal: controller.signal });
    expect(configure).toHaveBeenLastCalledWith({ provider_options: { anthropic: { top_p: 1 }, rusty: { auto_mode: true } } });
    toggle(false);
    expect(configure).toHaveBeenLastCalledWith({ provider_options: { anthropic: { top_p: 1 }, rusty: { auto_mode: false } } });
    controller.abort();
    toggle(true);
    expect(configure).toHaveBeenCalledTimes(2);
  });

  it("does not reconfigure a new session, which was opened with the current value", () => {
    const configure = vi.fn(() => Promise.resolve());
    followAutoMode({ recipe, continued: false, configure, signal: new AbortController().signal });
    expect(configure).not.toHaveBeenCalled();
  });

  it("keeps going when the session cannot be reconfigured", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const configure = vi.fn(() => Promise.reject(new Error("not supported")));
    followAutoMode({ recipe, continued: true, configure, signal: new AbortController().signal });
    await Promise.resolve();
    await Promise.resolve();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
