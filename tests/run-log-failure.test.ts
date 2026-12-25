import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withRunLog } from "../src/observability/run-logger.js";
import { CanaryError } from "../src/lib/cli-result.js";

describe("run-log that cannot be written", () => {
  const prev = process.env.CANARY_RUNS_LOG;
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "canary-runlog-"));
    // The log's parent is a regular file, so creating the log folder always fails.
    writeFileSync(join(dir, "blocker"), "");
    process.env.CANARY_RUNS_LOG = join(dir, "blocker", "runs.jsonl");
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.CANARY_RUNS_LOG;
    else process.env.CANARY_RUNS_LOG = prev;
    rmSync(dir, { recursive: true, force: true });
  });

  it("still returns the result of an action that succeeded", async () => {
    await expect(withRunLog("instrument", async () => "done")).resolves.toBe("done");
  });

  it("still throws the action's own typed error", async () => {
    await expect(
      withRunLog("instrument", async () => {
        throw new CanaryError("NOT_FOUND", "no such dir");
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
