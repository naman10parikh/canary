import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-pct-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function flagged(expr: string): boolean {
  writeFileSync(join(dir, "panel.promql"), `${expr}\n`);
  return runAudit(dir).findings.some((f) => f.pitfall === "averaged-percentiles");
}

describe("averaged percentiles (§6.1)", () => {
  it("flags the grouping-first form", () => {
    expect(flagged("avg by (job) (http_request_duration_p99)")).toBe(true);
    expect(flagged("avg without (pod) (http_request_duration_p95)")).toBe(true);
  });

  it("does not flag an average with no percentile, or the correct histogram form", () => {
    expect(flagged("avg by (job) (cpu_usage)")).toBe(false);
    expect(flagged("histogram_quantile(0.99, sum(rate(http_bucket[5m])) by (le))")).toBe(false);
  });
});
