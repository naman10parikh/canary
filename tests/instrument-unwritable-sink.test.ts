import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderBootstrap } from "../src/instrument/otel.js";

describe("the generated file sink when its folder cannot be created", () => {
  it("warns and lets the app start", () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-sink-"));
    try {
      // a file in the folder's place makes mkdir fail for every user, root included.
      writeFileSync(join(dir, ".otel-out"), "");
      const bootstrap = renderBootstrap({ kind: "file", dir: ".otel-out" }, "svc");
      const sink = bootstrap.slice(
        bootstrap.indexOf("import { mkdirSync"),
        bootstrap.indexOf("const sdk = new NodeSDK"),
      );
      const run = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", `${sink}\nprocess.stdout.write('app started');`],
        { cwd: dir, encoding: "utf8", timeout: 10000 },
      );
      expect(run.stdout).toBe("app started");
      expect(run.stderr).toContain("spans will be lost");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
