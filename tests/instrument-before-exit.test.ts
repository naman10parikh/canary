import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { renderBootstrap } from "../src/instrument/otel.js";

describe("the generated bootstrap when the last flush fails", () => {
  it("keeps the finished app's exit code at 0 and says the telemetry was lost", () => {
    const bootstrap = renderBootstrap({ kind: "otlp", endpoint: "http://localhost:4318" }, "job");
    const handlers = bootstrap.slice(bootstrap.indexOf("sdk.start();") + "sdk.start();".length);
    // NodeSDK.shutdown() rejects like this when the collector refuses the last batch.
    const code = `const sdk = { shutdown: async () => { throw new Error('collector down'); } };\n${handlers}`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
      encoding: "utf8",
      timeout: 10000,
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain("collector down");
  });
});
