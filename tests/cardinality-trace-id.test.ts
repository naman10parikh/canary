import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-traceid-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function labelsIn(line: string): string[] {
  writeFileSync(join(dir, "metrics.ts"), `${line}\n`);
  return detectCardinality(dir).unboundedLabels.map((f) => f.label);
}

describe("trace_id as a metric label (§5.1)", () => {
  it("flags trace_id in a label list, and the user_id beside it", () => {
    const labels = labelsIn("const h = new Histogram({ name: 'r', labelNames: ['user_id', 'trace_id'] });");
    expect(labels).toContain("trace_id");
    expect(labels).toContain("user_id");
  });

  it("still leaves trace and log lines alone", () => {
    expect(labelsIn("logger.info({ metric: 'x', trace_id: id });")).toEqual([]);
    expect(labelsIn("span.setAttribute('metric', { trace_id: id });")).toEqual([]);
  });
});
