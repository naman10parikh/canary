import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

function flagged(expr: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), "canary-percent-"));
  try {
    writeFileSync(join(dir, "alerts.yml"), `rules:\n  - alert: A\n    expr: ${expr}\n`);
    return runAudit(dir).findings.some((f) => f.pitfall === "rate-alert-no-volume-floor");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("rate alert with a decimal percentage (§2.1)", () => {
  it("flags 2.5% with no volume floor", () => {
    expect(flagged("failure_rate > 2.5%")).toBe(true);
  });

  it("accepts 2.5% with a volume floor", () => {
    expect(flagged("failure_rate > 2.5% AND count(errors) > 100")).toBe(false);
  });
});
