import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { renderBootstrap } from "../src/instrument/otel.js";

/** Run the bootstrap's own signal handlers against a stand-in SDK, followed by `app`. */
function runHandlers(app: string) {
  const bootstrap = renderBootstrap({ kind: "file", dir: ".otel-out" }, "svc");
  const handlers = bootstrap.slice(bootstrap.indexOf("sdk.start();") + "sdk.start();".length);
  const code = `const sdk = { shutdown: async () => {} };\n${handlers}\n${app}`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    timeout: 10000,
  });
}

describe("the generated bootstrap on SIGTERM", () => {
  it.each(["on", "once"])("lets an app that listens with process.%s finish draining", (method) => {
    const run = runHandlers(`
      process.${method}('SIGTERM', () => setTimeout(() => { process.stdout.write('drained'); process.exit(0); }, 200));
      setInterval(() => {}, 1000);
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(run.stdout).toBe("drained");
    expect(run.status).toBe(0);
  }, 15000);

  it("still exits when the app has no SIGTERM handler", () => {
    const run = runHandlers(`
      setInterval(() => {}, 1000);
      process.kill(process.pid, 'SIGTERM');
    `);
    expect(run.status).toBe(0);
  }, 15000);
});
