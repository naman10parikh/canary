import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { instrumentService } from "../src/instrument/otel.js";

// Serves one request to itself, then stops the way an orchestrator would.
const APP = `import http from 'node:http';
const server = http.createServer((_req, res) => res.end('ok')).listen(0, '127.0.0.1', () => {
  http.get({ host: '127.0.0.1', port: server.address().port, agent: false }, (res) => {
    res.resume();
    res.on('end', () => setTimeout(() => process.kill(process.pid, 'SIGTERM'), 200));
  });
});
`;

describe("--otlp <endpoint>", () => {
  it("receives the service's metrics as well as its traces", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-otlp-metrics-"));
    const urls: (string | undefined)[] = [];
    const collector = createServer((req, res) => {
      urls.push(req.url);
      req.resume();
      req.on("end", () => res.end());
    });
    collector.listen(0, "127.0.0.1");
    await once(collector, "listening");
    try {
      const { port } = collector.address() as AddressInfo;
      symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(dir, "node_modules"));
      writeFileSync(join(dir, "app.mjs"), APP);
      await instrumentService({ dir, otlp: `http://127.0.0.1:${port}` });
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("OTEL_")));
      const child = spawn(process.execPath, ["--import", "./canary-otel.mjs", "app.mjs"], {
        cwd: dir,
        stdio: "ignore",
        timeout: 30000,
        env: { ...env, OTEL_LOGS_EXPORTER: "none" },
      });
      await once(child, "exit");
      expect(urls).toContain("/v1/traces");
      expect(urls).toContain("/v1/metrics");
    } finally {
      collector.closeAllConnections();
      collector.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 40000);
});
