import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-floor-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function flagged(expr: string): boolean {
  writeFileSync(join(dir, "alerts.yml"), `groups:\n  - rules:\n      - alert: X\n        expr: ${expr}\n`);
  return runAudit(dir).findings.some((f) => f.pitfall === "rate-alert-no-volume-floor");
}

describe("rate alert volume floor (§2.1)", () => {
  it("does not mistake the rate threshold for a volume floor", () => {
    expect(flagged("http_error_rate_sum / http_error_rate_count > 0.05")).toBe(true);
    expect(flagged("error_rate = count(errors) / count(total) > 0.05")).toBe(true);
  });

  it("still accepts a real volume floor", () => {
    expect(flagged("failure_rate > 0.05 and count(errors) > 100")).toBe(false);
    expect(flagged("error_rate > 0.05 and http_requests_count > 100")).toBe(false);
    expect(flagged("count(errors) > 100 and failure_rate > 0.05")).toBe(false);
    expect(flagged("error_rate > 0.05 and rate(http_requests_count[5m]) > 0.5")).toBe(false);
  });
});
