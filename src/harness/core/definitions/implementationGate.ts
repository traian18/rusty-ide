// definitions/implementationGate.ts -- the single agent's "was it built?" gate check.
//
// A run asked to implement something must not end having changed only documents (2026-12-05
// exxora trace: "please finish the implementation" ended with edits to an OpenAPI draft and a
// status note, every todo ticked, and the gate passed). rusty-core's completion gate calls
// `update_todos {"check": "implementation"}`; this check fails once when the request asks for an
// implementation and the run changed no file outside the documentation, then lets the run end:
// a request that really wanted documents, or a real blocker, is said in the final answer.
import type { HostToolHandler } from "../CoreHarness";

/** The argument value rusty-core's gate passes to `update_todos` for this check. */
export const IMPLEMENTATION_CHECK = "implementation";

const ASKS_TO_BUILD = /\b(implement(s|ed|ing)?|implementation|build (it|this|that|them|the)|code (it|this|that)|write the code|finish (it|this|the work|the feature|the backend|the frontend))\b/i;
/** Requests that talk about implementing without asking for it now: a plan, a review or explanation, a question of approach, a "not yet". */
const ASKS_FOR_SOMETHING_ELSE = [
  /\bimplementation (plan|design|proposal|strategy|approach|outline|estimate)\b/i,
  /\b(make|write|create|draft|prepare|propose|give me|start with|need)\b[^.!?]*\bplan\b/i,
  /\b(explain|review|estimate)\b/i,
  /\bhow (would|should|do|could|can) (we|you|i)\b/i,
  /\b(do not|don't|dont|not yet)\b[^.!?]*\b(implement|build|code)/i,
];

/** Whether the user's message asks for code to be written now. */
export function asksForImplementation(message: string): boolean {
  const text = message.trim();
  if (!text || !ASKS_TO_BUILD.test(text)) return false;
  return !ASKS_FOR_SOMETHING_ELSE.some((pattern) => pattern.test(text));
}

const DOC_EXTENSIONS = /\.(md|mdx|markdown|txt|rst|adoc)$/i;
const DOC_FOLDERS = /(^|\/)(docs?|documentation|\.rusty)\//i;

/** Whether a changed file is documentation (prose, or anything kept in a docs folder) rather than the implementation. */
export function isDocumentation(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  return DOC_EXTENSIONS.test(normalized) || DOC_FOLDERS.test(normalized);
}

function report(changed: string[]): string {
  const what = changed.length
    ? `you changed only documentation (${changed.slice(0, 8).join(", ")}${changed.length > 8 ? ", …" : ""})`
    : "you changed no files";
  return `The request asks for an implementation, but ${what}. Build it now: the source code, migrations and tests the request needs, not more plans, contracts or status notes. A "proposed" or "draft" document, open decisions or a gate written earlier do not hold the work back: take the documented defaults or recommended options, say which you took, and build. Only if the request truly asked for documents alone, or you are blocked on something only the user can give (a credential, a value in neither the code nor its history), say exactly that in your final answer instead.`;
}

/**
 * Wraps `update_todos` so the gate's `{"check": "implementation"}` call runs this check; every other
 * call goes to the task list. Fails at most once per run, so a run that explains itself can end.
 */
export function withImplementationCheck(handler: HostToolHandler, message: string, modifiedFiles: ReadonlySet<string>): HostToolHandler {
  let reported = false;
  return async (args, ...rest) => {
    if ((args as { check?: unknown } | undefined)?.check !== IMPLEMENTATION_CHECK) return handler(args, ...rest);
    const changed = [...modifiedFiles];
    if (reported || !asksForImplementation(message) || changed.some((path) => !isDocumentation(path))) {
      return { ok: true, output: "The implementation check passed." };
    }
    reported = true;
    return { ok: false, error: report(changed) };
  };
}
