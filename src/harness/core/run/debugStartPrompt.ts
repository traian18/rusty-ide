// What the command-permission dialog shows when the agent starts the
// debugger (`debug_start` in rusty-core's tool-debug crate): the program it
// will run, with its arguments and working folder, as if it were a command.

import { classifyCommandRisk } from "../../commandPolicy";
import type { CommandPermissionRequest } from "../../contract";

export const DEBUG_START_TOOL = "debug_start";

type Prompt = Pick<CommandPermissionRequest, "command" | "risk" | "sessionGrantScope" | "sessionGrantProgram" | "description">;

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);

/** The dialog's command for a `debug_start` call's arguments. */
export function debugStartPrompt(input: unknown): Prompt {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const cwd = text(args.cwd) ?? "workspace root";
  const timeoutMs = (typeof args.wait_seconds === "number" ? args.wait_seconds : 5) * 1000;
  const adapter = text(args.adapter);
  const under = adapter ? `the ${adapter} debugger` : "the debugger";
  if (args.mode === "attach") {
    const pid = typeof args.pid === "number" ? String(args.pid) : "?";
    return {
      command: { program: "attach", args: [`pid ${pid}`], cwd, timeoutMs },
      // Attaching stops and reads a process the agent did not start.
      risk: "elevated",
      sessionGrantScope: "exact_command",
      sessionGrantProgram: DEBUG_START_TOOL,
      description: `Attach ${under} to process ${pid}?`,
    };
  }
  const module = text(args.module);
  const program = module ? "python" : text(args.program) ?? "?";
  const programArgs = [...(module ? ["-m", module] : []), ...(Array.isArray(args.args) ? args.args.map(String) : [])];
  const command = { program, args: programArgs, cwd, timeoutMs };
  return {
    command,
    risk: classifyCommandRisk(command),
    sessionGrantScope: "exact_command",
    sessionGrantProgram: DEBUG_START_TOOL,
    description: `Run ${[program, ...programArgs].join(" ")} under ${under}?`,
  };
}
