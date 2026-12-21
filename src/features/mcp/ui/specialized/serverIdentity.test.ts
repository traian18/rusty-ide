import { describe, expect, it } from "vitest";
import { knownIntegration } from "./serverIdentity";

describe("knownIntegration", () => {
  it("recognises a server by its id, URL or command", () => {
    expect(knownIntegration({ name: "linear" })?.label).toBe("Linear");
    expect(knownIntegration({ name: "issues", transport: { url: "https://mcp.sentry.dev/mcp" } })?.label).toBe("Sentry");
    expect(knownIntegration({ name: "browser", transport: { command: "npx", args: ["@playwright/mcp@latest"] } })?.label).toBe("Playwright");
    expect(knownIntegration({ name: "gh", transport: { url: "https://api.githubcopilot.com/mcp/" } })?.tab).toBe("github");
  });

  it("matches whole words, the more specific first", () => {
    expect(knownIntegration({ name: "github" })?.label).toBe("GitHub");
    expect(knownIntegration({ name: "git", transport: { command: "uvx", args: ["mcp-server-git"] } })?.label).toBe("Git");
    expect(knownIntegration({ name: "jira-cloud" })?.tab).toBe("atlassian");
    expect(knownIntegration({ name: "timeline-db" })).toBeUndefined();
  });

  it("leaves unknown servers unmatched", () => {
    expect(knownIntegration({ name: "mydb", displayName: "Internal DB", transport: { command: "./db-mcp" } })).toBeUndefined();
  });
});
