import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";
import { detectCardinality } from "../src/cardinality/detect.js";

let big: string;
let small: string;

beforeAll(() => {
  big = mkdtempSync(join(tmpdir(), "canary-big-"));
  for (let i = 0; i < 5000; i++) writeFileSync(join(big, `f${i}.json`), "{}");
  mkdirSync(join(big, "sub"));
  writeFileSync(
    join(big, "sub", "metrics.ts"),
    "const h = new Histogram({ name: 'r', labelNames: ['user_id'] });\n",
  );
  small = mkdtempSync(join(tmpdir(), "canary-small-"));
  writeFileSync(join(small, "a.json"), "{}");
}, 60000);

afterAll(() => {
  rmSync(big, { recursive: true, force: true });
  rmSync(small, { recursive: true, force: true });
}, 60000);

describe("a scan that stops at the file limit says so", () => {
  it("adds a scan-truncated finding to the audit", () => {
    expect(runAudit(big).findings.map((f) => f.pitfall)).toContain("scan-truncated");
    expect(runAudit(small).findings).toEqual([]);
  }, 60000);

  it("marks the cardinality result as truncated", () => {
    expect(detectCardinality(big).truncated).toBe(true);
    expect(detectCardinality(small).truncated).toBe(false);
  }, 60000);
});
