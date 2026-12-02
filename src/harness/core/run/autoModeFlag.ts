// Auto mode reaches core as `execution_params.provider_options.rusty.auto_mode`: with it on, the
// supervisor may decide for the user what a stopped run waits on (core `transitions/advice.rs`).
// Providers ignore the `rusty` options, so the flag costs no cache. It is kept out of the session's
// reuse key, so toggling Auto mode never opens a new session: a kept session and a running one are
// told with a `configure_execution` update instead.

import { isAutoMode, onAutoMode } from "../../autoMode";
import type { ExecutionParams, SessionRecipe } from "../SessionRecipe";

type ProviderOptions = Record<string, unknown> & { rusty?: Record<string, unknown> };

/** The provider options with the Auto flag set to `on`, the rest as they were. */
export function withAutoFlag(options: unknown, on: boolean): ProviderOptions {
  const base: ProviderOptions = options && typeof options === "object" ? { ...(options as ProviderOptions) } : {};
  return { ...base, rusty: { ...(base.rusty ?? {}), auto_mode: on } };
}

/** The recipe with the current Auto flag; a workflow's recipe as it is (its steps answer through
 * the workflow's own Auto handling). */
export function withAutoMode(recipe: SessionRecipe, workflow: boolean, on: boolean = isAutoMode()): SessionRecipe {
  if (workflow) return recipe;
  const params = recipe.execution_params ?? {};
  return { ...recipe, execution_params: { ...params, provider_options: withAutoFlag(params.provider_options, on) } };
}

/** The recipe as its reuse key sees it: without the Auto flag. */
export function withoutAutoMode(recipe: SessionRecipe): SessionRecipe {
  const params = recipe.execution_params;
  const rusty = (params?.provider_options as ProviderOptions | undefined)?.rusty;
  if (!params || !rusty || !("auto_mode" in rusty)) return recipe;
  const { auto_mode: _flag, ...rest } = rusty;
  const options = { ...(params.provider_options as ProviderOptions) };
  if (Object.keys(rest).length) options.rusty = rest;
  else delete options.rusty;
  const { provider_options: _options, ...others } = params;
  return { ...recipe, execution_params: Object.keys(options).length ? { ...others, provider_options: options } : others };
}

/** Keeps the session's Auto flag in step with the switch until `signal` aborts: at once for a kept
 * session (opened under an older value), then on every toggle. A session that cannot be
 * reconfigured keeps the value it was opened with. */
export function followAutoMode(options: {
  recipe: SessionRecipe;
  continued: boolean;
  configure: (params: ExecutionParams) => Promise<void>;
  signal: AbortSignal;
}): void {
  const { recipe, configure, signal } = options;
  if (signal.aborted) return;
  const send = (on: boolean) => {
    const params: ExecutionParams = { provider_options: withAutoFlag(recipe.execution_params?.provider_options, on) };
    void configure(params).catch((error: unknown) => console.warn("Could not tell the session about Auto mode:", error));
  };
  if (options.continued) send(isAutoMode());
  const stop = onAutoMode(send);
  signal.addEventListener("abort", stop, { once: true });
}
