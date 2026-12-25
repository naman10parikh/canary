import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-case-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the reported label keeps its case (§5.1)", () => {
  it("names userId, not userid, in the finding and the Collector config", () => {
    writeFileSync(
      join(dir, "metrics.ts"),
      "const h = new Histogram({ name: 'r', labelNames: ['userId'] });\n",
    );
    const r = detectCardinality(dir);
    expect(r.unboundedLabels.map((f) => f.label)).toEqual(["userId"]);
    expect(r.unboundedLabels[0]?.collectorConfig).toContain("key: userId\n");
    expect(r.collectorConfig).toContain("key: userId\n");
  });
});
