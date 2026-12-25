import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-block-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function labelsIn(file: string, line: string): string[] {
  writeFileSync(join(dir, file), `${line}\n`);
  const labels = detectCardinality(dir).unboundedLabels.map((f) => f.label);
  rmSync(join(dir, file));
  return labels;
}

describe("a code block is not a PromQL selector (§5.1)", () => {
  it("does not flag a variable assigned inside braces", () => {
    expect(labelsIn("a.ts", 'if (!ok) { const path = "/tmp/out"; save(path); }')).toEqual([]);
    expect(labelsIn("b.ts", "reset(() => { email = null; });")).toEqual([]);
  });

  it("still flags a PromQL selector, plain or escaped in dashboard JSON", () => {
    expect(labelsIn("c.promql", 'sum(http_requests_total{user_id="42"})')).toEqual(["user_id"]);
    expect(labelsIn("d.promql", 'http_requests_total{job="api", user_id=~"4.*"}')).toEqual(["user_id"]);
    expect(labelsIn("e.json", '{ "expr": "http_requests_total{user_id=\\"42\\"}" }')).toEqual(["user_id"]);
  });
});
