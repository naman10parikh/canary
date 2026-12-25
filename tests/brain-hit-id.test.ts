import { describe, it, expect } from "vitest";
import { parseSearchOutput } from "../src/cli/commands/brain.js";
import { explainId } from "../src/mcp/tools/brain-ops.js";

/** The ID a search hit on this KNOWN-PITFALLS.md heading carries. */
function idFor(heading: string): string | null | undefined {
  const stdout = ["[1] brain/KNOWN-PITFALLS.md (score: 100)", "    ---", `    ${heading}`, "    ---"].join("\n");
  return parseSearchOutput(stdout)[0]?.id;
}

describe("brain search: the ID of a pitfall hit", () => {
  it("is the heading's own number, not a section cited later in the heading", () => {
    const id = idFor("### 10.3 Dead/dying on-call tools — `ecosystem-06 §6.1`, `ecosystem-14 §14.1`");
    expect(id).toBe("§10.3");
    expect(explainId(id ?? "").heading).toContain("on-call tools");
  });

  it("is set for a numbered heading that has no section sign", () => {
    expect(idFor("### 1b.3 `tracesSampleRate: 1.0` in prod")).toBe("§1b.3");
  });

  it("still reads a heading that starts with the section sign", () => {
    expect(idFor("## §1b Sentry init/config — `ecosystem-01 §1.4`")).toBe("§1b");
  });
});
