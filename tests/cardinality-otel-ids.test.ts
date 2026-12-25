import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-otelid-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function labelsIn(line: string): string[] {
  writeFileSync(join(dir, "metrics.ts"), `${line}\n`);
  return detectCardinality(dir).unboundedLabels.map((f) => f.label);
}

describe("OTel-style id attributes on a metric (§5.1)", () => {
  it("flags quoted user.id, request.id and session.id", () => {
    expect(labelsIn("requestCounter.add(1, { 'user.id': id });")).toEqual(["user.id"]);
    expect(labelsIn('requestCounter.add(1, { "request.id": id });')).toEqual(["request.id"]);
    expect(labelsIn("requestCounter.add(1, { 'session.id': id });")).toEqual(["session.id"]);
  });

  it("leaves a plain property read alone", () => {
    expect(labelsIn("gauge.set(totals[user.id]);")).toEqual([]);
  });
});
