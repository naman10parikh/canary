import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKFLOW = fileURLToPath(new URL("../workflows/rsi.workflow.js", import.meta.url));
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Run the loop in a throwaway repo. PATH is an empty folder, so npm is not found and nothing goes online. */
function runLoop(withBrain: boolean): { status: number | null; stdout: string } {
  const root = mkdtempSync(join(tmpdir(), "canary-rsi-"));
  roots.push(root);
  for (const dir of ["workflows", "brain", "bin"]) mkdirSync(join(root, dir));
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  const script = join(root, "workflows", "rsi.workflow.js");
  copyFileSync(WORKFLOW, script);
  if (withBrain) {
    writeFileSync(join(root, "brain", "TOOL-MATRIX.md"), "Opsgenie: shutdown, never use it.\n");
  }
  const res = spawnSync(process.execPath, [script, "--deterministic"], {
    cwd: root,
    encoding: "utf8",
    env: { PATH: join(root, "bin") },
  });
  return { status: res.status, stdout: res.stdout };
}

describe("RSI deterministic loop exit code", () => {
  it("fails when no brain file could be read", () => {
    const res = runLoop(false);
    expect(res.stdout).toContain("RSI deterministic loop: FAIL");
    expect(res.status).toBe(1);
  });

  it("passes when the brain is there", () => {
    const res = runLoop(true);
    expect(res.stdout).toContain("RSI deterministic loop: OK");
    expect(res.status).toBe(0);
  });
});
