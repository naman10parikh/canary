import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

function floorFindings(yaml: string): number[] {
  const dir = mkdtempSync(join(tmpdir(), "canary-floor-"));
  try {
    writeFileSync(join(dir, "alerts.yml"), yaml);
    return runAudit(dir)
      .findings.filter((f) => f.pitfall === "rate-alert-no-volume-floor")
      .map((f) => f.line);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the volume floor must be in the same rule (§2.1)", () => {
  it("does not take a count in the next rule as a floor", () => {
    const yaml = "rules:\n  - alert: A\n    expr: error_rate > 0.05\n  - alert: B\n    expr: queue_count > 100\n";
    expect(floorFindings(yaml)).toEqual([3]);
  });

  it("does not take a count in the previous rule as a floor", () => {
    const yaml = "rules:\n  - alert: B\n    expr: queue_count > 100\n  - alert: A\n    expr: error_rate > 0.05\n";
    expect(floorFindings(yaml)).toEqual([5]);
  });

  it("still accepts a floor on another line of the same rule", () => {
    const yaml = "rules:\n  - alert: A\n    expr: |\n      error_rate > 0.05\n      and requests_count > 100\n";
    expect(floorFindings(yaml)).toEqual([]);
  });
});
