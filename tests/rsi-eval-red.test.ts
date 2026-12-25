import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKFLOW = fileURLToPath(new URL("../workflows/rsi.workflow.js", import.meta.url));
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Run the loop in a throwaway repo whose eval command exits with `evalExit`. PATH holds only node, so npm is not found. */
function runLoop(evalExit: number): { status: number | null; stdout: string } {
  const root = mkdtempSync(join(tmpdir(), "canary-rsi-eval-"));
  roots.push(root);
  for (const dir of ["workflows", "brain", "bin", "eval", "dist/cli"]) mkdirSync(join(root, dir), { recursive: true });
  symlinkSync(process.execPath, join(root, "bin", "node"));
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(root, "brain", "TOOL-MATRIX.md"), "Opsgenie: shutdown, never use it.\n");
  writeFileSync(join(root, "dist", "cli", "index.js"), `process.exit(${evalExit});\n`);
  const script = join(root, "workflows", "rsi.workflow.js");
  copyFileSync(WORKFLOW, script);
  const res = spawnSync(process.execPath, [script, "--deterministic"], {
    cwd: root,
    encoding: "utf8",
    env: { PATH: join(root, "bin") },
  });
  return { status: res.status, stdout: res.stdout };
}

describe("RSI loop and the eval result", () => {
  it("fails when the evals ran and were red", () => {
    const res = runLoop(1);
    expect(res.stdout).toContain("RSI deterministic loop: FAIL");
    expect(res.status).toBe(1);
  });

  it("passes when the evals ran and were green", () => {
    const res = runLoop(0);
    expect(res.stdout).toContain("gate passed:                  true");
    expect(res.status).toBe(0);
  });
});
