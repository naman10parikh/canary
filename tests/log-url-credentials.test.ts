import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger } from "../src/lib/logger.js";
import { instrumentService } from "../src/instrument/otel.js";
import { withRunLog } from "../src/observability/run-logger.js";

describe("a login inside a URL never reaches a log (OPINIONS B8)", () => {
  it("is stripped from a logger line, and the host is kept", () => {
    let out = "";
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      out += String(chunk);
      return true;
    });
    try {
      new Logger().error("instrumenting service", { otlp: "https://user:not-a-real-key@otlp.example.com/v1" });
    } finally {
      spy.mockRestore();
    }
    expect(out).not.toContain("not-a-real-key");
    const line = JSON.parse(out) as { otlp: string };
    expect(line.otlp).toBe("https://[REDACTED]@otlp.example.com/v1");
  });

  it("is stripped from the error saved in the run log", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-url-cred-"));
    const prev = process.env.CANARY_RUNS_LOG;
    process.env.CANARY_RUNS_LOG = join(dir, "runs.jsonl");
    try {
      await expect(
        withRunLog("instrument", () =>
          instrumentService({ dir, otlp: "grpc://user:not-a-real-key@otlp.example.com" }),
        ),
      ).rejects.toThrow(/--otlp must be/);
      const saved = readFileSync(join(dir, "runs.jsonl"), "utf8");
      expect(saved).toContain("otlp.example.com");
      expect(saved).not.toContain("not-a-real-key");
    } finally {
      if (prev === undefined) delete process.env.CANARY_RUNS_LOG;
      else process.env.CANARY_RUNS_LOG = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
