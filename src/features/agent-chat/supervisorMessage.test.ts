import { describe, expect, it } from "vitest";
import { supervisorMessageText } from "./supervisorMessage";

describe("supervisorMessageText", () => {
  it("titles the verdict and says when the answer was held", () => {
    expect(supervisorMessageText({ verdict: "steer", message: " Edit src/a.rs first. ", blocking: true }))
      .toBe("**The supervisor steered the run before it finished.**\n\nEdit src/a.rs first.");
    expect(supervisorMessageText({ verdict: "replan", message: "", blocking: false }))
      .toBe("**The supervisor asked the run to replan.**");
  });

  it("words an Auto mode decision as made for the user", () => {
    expect(supervisorMessageText({ verdict: "decide", message: "Include the model in the key.", blocking: true }))
      .toBe("**Auto mode is on, so the supervisor made this decision for you.**\n\nInclude the model in the key.");
  });
});
