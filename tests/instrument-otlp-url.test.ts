import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { instrumentService, parseOtlpTarget, renderBootstrap } from "../src/instrument/otel.js";

describe("--otlp given as the full traces URL", () => {
  it.each(["http://localhost:4318/v1/traces", "http://localhost:4318/v1/traces/"])(
    "exports to /v1/traces once for %s",
    (raw) => {
      const bootstrap = renderBootstrap(parseOtlpTarget(raw), "svc");
      expect(bootstrap).toContain('url: "http://localhost:4318/v1/traces"');
    },
  );
});

describe("--otlp with a key in the address", () => {
  it("keeps the key in the bootstrap, which needs it, and out of the printed result", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-otlp-key-"));
    try {
      const result = await instrumentService({ dir, otlp: "https://tenant:S3cr3tK3y@otel.example.com" });
      expect(result.exporter).toEqual({ kind: "otlp", endpoint: "https://[REDACTED]@otel.example.com" });
      expect(readFileSync(join(dir, "canary-otel.mjs"), "utf8")).toContain("tenant:S3cr3tK3y@otel.example.com/v1/traces");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
