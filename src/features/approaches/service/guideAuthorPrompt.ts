// The prompt the guide author runs with (spec 0003, C34, C37): the guide as it is, excerpts of
// runs where it was delivered and the run failed or stalled, and the rules for a proposal.

import type { OutcomeRecord } from "../model";

/** What one failed or stalled run shows the author: its record and a short excerpt of the chat. */
export interface RunExcerpt {
  record: OutcomeRecord;
  /** The task, the guide's arrival and how the run ended, trimmed. Empty when the chat is gone. */
  excerpt: string;
}

/** The most runs one proposal draws on. */
export const MAX_RUNS = 6;
const EXCERPT_CHARS = 2500;

export const GUIDE_AUTHOR_SYSTEM_PROMPT = `You improve approach guides for coding agents. An approach guide tells a model how to go about one kind of problem (debugging a failing check, refactoring a long method, and so on): short, numbered, concrete steps.

You get a guide and runs where it was handed to a model and the run still failed or stalled. Find what in the guide let the model go wrong (a missing step, a vague step, a wrong order, advice that does not fit the situation) and rewrite the guide's body to fix that.

Rules:
- Write original text in your own words. Do not copy passages from books, articles or other sources.
- Keep the guide's purpose and its front matter fields; change only the body unless the "use when" description is clearly wrong.
- Keep it short: at most about 400 words. Steps a model can act on, not background.
- Base every change on the runs you were given; name the run each reason draws on.
- If the runs do not show a problem in the guide (the failures had other causes), say so and return the guide unchanged.

Answer with JSON only:
{"text": "<the whole SKILL.md, front matter included>", "reasons": ["<why this change, citing run ids>"], "runs": ["<run ids you drew on>"]}`;

function trimmed(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}\n[…]` : text;
}

/** The user message: the guide file and the runs. */
export function guideAuthorPrompt(guideFile: string, runs: RunExcerpt[]): string {
  const shown = runs.slice(0, MAX_RUNS).map(({ record, excerpt }) => [
    `<run id="${record.run_id}" outcome="${record.outcome}" version="${record.version}" trigger="${record.trigger}" model="${record.model ?? "unknown"}" failed_checks_after="${record.failed_checks_after}" signals_after="${record.signals_after}">`,
    excerpt.trim() ? trimmed(excerpt.trim(), EXCERPT_CHARS) : "(the chat of this run is no longer available)",
    "</run>",
  ].join("\n"));
  return [`<guide>\n${guideFile.trim()}\n</guide>`, `Runs where the guide was delivered and the run did not pass:\n\n${shown.join("\n\n")}`].join("\n\n");
}

interface ChatLine { role: string; content: string; phase?: string }

/** A run's chat in short: the request, the guides it was handed, and how the agent ended. */
export function chatExcerpt(messages: ChatLine[]): string {
  const clip = (text: string, limit: number) => trimmed(text.trim(), limit);
  const request = [...messages].reverse().find((message) => message.role === "user");
  const guides = messages.filter((message) => message.phase === "guide").map((message) => clip(message.content, 300));
  const answer = [...messages].reverse().find((message) => message.role === "assistant" && message.content.trim());
  return [
    request ? `Request: ${clip(request.content, 600)}` : "",
    ...guides.map((guide) => `Guide delivered:\n${guide}`),
    answer ? `Last answer: ${clip(answer.content, 1200)}` : "",
  ].filter(Boolean).join("\n\n");
}
