import { describe, expect, it } from "vitest";
import { traceStartPrompt } from "./traceStartPrompt";
import { permissionPrompt } from "./hostCalls";

describe("traceStartPrompt", () => {
  it("shows the program it runs and what it traces", () => {
    const prompt = traceStartPrompt({ program: "./app", args: ["--serve"], functions: ["open", "SSL_write"], wait_seconds: 30 });
    expect(prompt.command).toEqual({ program: "./app", args: ["--serve"], cwd: "workspace root", timeoutMs: 30000 });
    expect(prompt.sessionGrantScope).toBe("exact_command");
    expect(prompt.description).toBe("Run ./app --serve under the tracer and trace open, SSL_write?");
  });

  it("shortens a long list of what it traces", () => {
    const prompt = traceStartPrompt({ program: "./app", functions: ["a", "b"], objc_methods: ["-[NSURLSession *]"], modules: ["libssl.dylib"] });
    expect(prompt.description).toContain("trace a, b, -[NSURLSession *] and 1 more?");
  });

  it("asks with more care before attaching to a running process", () => {
    expect(traceStartPrompt({ mode: "attach", pid: 4242, functions: ["recv"] })).toMatchObject({
      risk: "elevated",
      description: "Attach the tracer to process 4242 and trace recv?",
      command: { program: "frida-trace", args: ["-p 4242"] },
    });
    expect(traceStartPrompt({ mode: "attach", process: "Safari", functions: ["recv"] }).command.args).toEqual(["-n Safari"]);
  });

  it("is what the core permission prompt uses for trace_start", () => {
    const request = { id: "p1", tool_call: { id: "c1", name: "trace_start", arguments: { program: "./prog", functions: ["open"] } } };
    const prompt = permissionPrompt(request as never, "s1");
    expect(prompt.command.program).toBe("./prog");
    expect(prompt.description).toContain("under the tracer");
  });
});
