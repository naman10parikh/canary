// A scan names each code file that canary does not read. A Dockerfile has no ending, and it can hold `FROM prom/prometheus:v3.11`,
// which `audit` looks for, so a clean result must not pass over it.
import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

let dir = "";
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), "canary-unread-"))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function notRead(name: string): boolean {
  const root = mkdtempSync(join(dir, "p-"));
  mkdirSync(join(root, "deploy"));
  writeFileSync(join(root, "index.ts"), "export {};\n");
  writeFileSync(join(root, "deploy", name), "x\n");
  return JSON.stringify(runAudit(root).findings).includes(name);
}

it.each(["Dockerfile", "Dockerfile.prod", "Containerfile", "start.sh", "app.py"])("names %s", (name) => {
  expect(notRead(name)).toBe(true);
});

it.each(["logo.png", "Dockerfiles.txt", "LICENSE"])("does not name %s, which holds no code", (name) => {
  expect(notRead(name)).toBe(false);
});
