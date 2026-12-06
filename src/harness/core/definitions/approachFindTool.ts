// `approach.find` answered by the IDE with the smart tools model (spec 0003, T16). Registered
// only when the "Find guides with the smart tools model" setting is on (recipe `host_find`):
// the helper reads the guide catalog and the situation and returns guide ids with reasons, and
// may add a condensed excerpt of the best one (sent with an `approach_delivered` hint so the run
// counts it). With no helper model, on an error or past the deadline, the built-in word ranking
// (`approaches_rank`) answers instead.

import { invoke } from "@tauri-apps/api/core";
import type { ToolHint } from "@rusty/harness-sdk";
import type { HostToolHandler } from "../CoreHarness";
import type { HostToolOutcome } from "../engine/CoreEngineClient";
import { resolveSelectorModel, type SelectorModelConfig, type SmartToolSettingsSnapshot } from "../smartToolConfig";
import { RoutedSelectorModelInvoker, type SelectorModelInvoker } from "../semanticRead/modelInvoker";

export { APPROACH_FIND, APPROACH_FIND_TOOL } from "./approachFindSpec";

/** How long the helper may take before the word ranking answers. */
export const HELPER_DEADLINE_MS = 8000;
const MAX_MATCHES = 3;
/** Guide text the helper may see, in characters (about 6,000 tokens). */
const BODY_BUDGET = 24000;

export interface GuideSummary { id: string; version: number; title: string; use_when: string }
interface RankedGuide { id: string; title: string; use_when: string }
interface GuideText { id: string; version: number; body: string }

export interface ApproachFindDependencies {
  workspaceRoot: string;
  /** The smart tools model; absent → the word ranking answers. */
  helper?: { selector: Required<SelectorModelConfig>; invoker: SelectorModelInvoker };
  deadlineMs?: number;
  list?: (root: string) => Promise<GuideSummary[]>;
  rank?: (root: string, situation: string) => Promise<RankedGuide[]>;
  texts?: (root: string, ids: string[]) => Promise<GuideText[]>;
}

const defaults = {
  list: async (root: string) => ((await invoke("approaches_list", { root, inScope: true })) as { guides: GuideSummary[] }).guides,
  rank: (root: string, situation: string) => invoke<RankedGuide[]>("approaches_rank", { root, situation, limit: MAX_MATCHES }),
  texts: (root: string, ids: string[]) => invoke<GuideText[]>("approaches_texts", { root, ids }),
};

interface HelperAnswer { matches?: Array<{ id?: unknown; reason?: unknown }>; excerpt?: { id?: unknown; text?: unknown } }

export function helperPrompt(guides: GuideSummary[], texts: GuideText[]): string {
  const catalog = guides.map((guide) => `- ${guide.id}: ${guide.title} — use when ${guide.use_when}`).join("\n");
  const bodies = texts.map((text) => `<guide id="${text.id}">\n${text.body.trim()}\n</guide>`).join("\n\n");
  return [
    "You choose approach guides for a coding agent. Each guide says how to go about one kind of problem.",
    "Pick at most three guides from the catalog that fit the agent's situation, best first, each with one sentence on why. Use only ids from the catalog; pick none when nothing fits.",
    "If the best guide's text is below, you may also give a condensed excerpt of it: only the steps that matter for this situation, in the guide's own words, under 120 words.",
    "Answer with JSON only: {\"matches\": [{\"id\": \"...\", \"reason\": \"...\"}], \"excerpt\": {\"id\": \"...\", \"text\": \"...\"}} (excerpt optional).",
    `Catalog:\n${catalog}`,
    bodies ? `Guide texts:\n${bodies}` : "",
  ].filter(Boolean).join("\n\n");
}

function parseAnswer(text: string): HelperAnswer {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("the helper did not answer with JSON");
  return JSON.parse(text.slice(start, end + 1)) as HelperAnswer;
}

/** The texts the helper sees: the word ranking's best first, within the budget. */
async function helperTexts(deps: Required<Pick<ApproachFindDependencies, "rank" | "texts">>, root: string, situation: string): Promise<GuideText[]> {
  const ranked = await deps.rank(root, situation).catch(() => [] as RankedGuide[]);
  if (ranked.length === 0) return [];
  const texts = await deps.texts(root, ranked.map((guide) => guide.id));
  const kept: GuideText[] = [];
  let used = 0;
  for (const text of texts) {
    if (used + text.body.length > BODY_BUDGET) break;
    kept.push(text);
    used += text.body.length;
  }
  return kept;
}

async function askHelper(deps: ApproachFindDependencies & typeof defaults, situation: string, signal: AbortSignal): Promise<HostToolOutcome> {
  const helper = deps.helper!;
  const guides = await deps.list(deps.workspaceRoot);
  if (guides.length === 0) return { ok: true, output: JSON.stringify({ matches: [], note: "no approach guides exist in this workspace; go on without one." }) };
  const texts = await helperTexts(deps, deps.workspaceRoot, situation);
  const answer = parseAnswer(await helper.invoker.invoke({
    providerId: helper.selector.providerId,
    modelId: helper.selector.modelId,
    provider: helper.selector.provider,
    systemPrompt: helperPrompt(guides, texts),
    userPrompt: `The agent's situation: ${situation}`,
    signal,
    workspaceRoot: deps.workspaceRoot,
  }));
  const byId = new Map(guides.map((guide) => [guide.id, guide]));
  const matches = (answer.matches ?? [])
    .filter((match) => typeof match.id === "string" && byId.has(match.id))
    .slice(0, MAX_MATCHES)
    .map((match) => {
      const guide = byId.get(match.id as string)!;
      return { id: guide.id, title: guide.title, use_when: guide.use_when, reason: typeof match.reason === "string" ? match.reason : "" };
    });
  const output: Record<string, unknown> = { matches, chosen_by: "helper" };
  const hints: ToolHint[] = [];
  const excerptId = typeof answer.excerpt?.id === "string" ? answer.excerpt.id : undefined;
  const excerptText = typeof answer.excerpt?.text === "string" ? answer.excerpt.text.trim() : "";
  const excerptGuide = excerptId ? texts.find((text) => text.id === excerptId) : undefined;
  if (excerptGuide && excerptText && matches.some((match) => match.id === excerptGuide.id)) {
    output.excerpt = { id: excerptGuide.id, version: excerptGuide.version, condensed: true, text: excerptText, note: `condensed by a helper model; approach.load ${excerptGuide.id} reads the whole guide.` };
    hints.push({ kind: "approach_delivered", id: excerptGuide.id, version: excerptGuide.version, condensed: true });
  }
  if (matches.length === 0) output.note = "no guide fits this situation; describe the problem in other words, or go on without one.";
  return { ok: true, output: JSON.stringify(output), ...(hints.length ? { hints } : {}) };
}

async function wordRanking(deps: ApproachFindDependencies & typeof defaults, situation: string, why?: string): Promise<HostToolOutcome> {
  const matches = await deps.rank(deps.workspaceRoot, situation);
  const output: Record<string, unknown> = { matches };
  if (matches.length === 0) output.note = "no guide matched; describe the problem in other words, or go on without one.";
  if (why) output.helper = why;
  return { ok: true, output: JSON.stringify(output) };
}

export function approachFindTool(dependencies: ApproachFindDependencies): HostToolHandler {
  const deps = { ...defaults, ...dependencies };
  return async (args, signal) => {
    const situation = String((args as { situation?: unknown } | undefined)?.situation ?? "").trim();
    if (!situation) return { ok: false, error: "approach.find needs a situation: one or two sentences on what is going wrong." };
    try {
      if (!deps.helper) return await wordRanking(deps, situation);
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener?.("abort", abort);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), deps.deadlineMs ?? HELPER_DEADLINE_MS); });
      try {
        const answer = await Promise.race([askHelper(deps, situation, controller.signal).catch((error: unknown) => error instanceof Error ? error : new Error(String(error))), deadline]);
        if (answer === "timeout") {
          controller.abort();
          return await wordRanking(deps, situation, "the helper model took too long; these are matched by shared words");
        }
        if (answer instanceof Error) return await wordRanking(deps, situation, `the helper model failed (${answer.message}); these are matched by shared words`);
        return answer;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener?.("abort", abort);
      }
    } catch (error) {
      return { ok: false, error: `approach.find failed: ${error instanceof Error ? error.message : String(error)}` };
    }
  };
}

/** The smart tools model a run's helper uses: the first configured of Smart Read, Smart Search
 * and Smart Web Extract. Undefined when none is usable, so the word ranking answers. */
export function approachFindHelper(settings: SmartToolSettingsSnapshot | undefined): ApproachFindDependencies["helper"] {
  if (!settings) return undefined;
  const tools = [[settings.read, "smart file reading"], [settings.search, "smart code search"], [settings.webExtract, "smart web extraction"]] as const;
  for (const [tool, name] of tools) {
    try {
      const selector = resolveSelectorModel(tool, settings, name);
      if (selector?.provider) return { selector: { ...selector, provider: selector.provider }, invoker: new RoutedSelectorModelInvoker() };
    } catch {
      // This tool's model is not usable; try the next.
    }
  }
  return undefined;
}

/** The guides a workflow may name, for the Workflow Author's `workflow_catalog` (every
 * language: a workflow may run anywhere in the workspace). Empty when they cannot be listed. */
export async function authorGuideCatalog(root: string): Promise<Array<{ id: string; title: string; use_when: string }>> {
  try {
    const list = (await invoke("approaches_list", { root })) as { guides: GuideSummary[] };
    return list.guides.map(({ id, title, use_when }) => ({ id, title, use_when }));
  } catch {
    return [];
  }
}
