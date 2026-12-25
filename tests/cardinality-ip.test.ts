import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "canary-ip-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function labelsIn(line: string): string[] {
  writeFileSync(join(dir, "metrics.ts"), `${line}\n`);
  return detectCardinality(dir).unboundedLabels.map((f) => f.label);
}

describe("the `ip` label (§5.1)", () => {
  it("does not flag the word `description` on a counter", () => {
    expect(labelsIn("const c = meter.createCounter('orders_total', { description: 'Orders placed' });")).toEqual([]);
  });

  it("still flags real ip labels", () => {
    for (const name of ["ip", "client_ip", "clientIp", "clientIP", "clientip", "ip_address"]) {
      expect(labelsIn(`const h = new Histogram({ name: 'r', labelNames: ['${name}'] });`), name).toContain("ip");
    }
  });
});
