import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

describe("the generated bootstrap's latency histogram", () => {
  it("records http.server.request.duration for a served request", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-histogram-"));
    try {
      symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(dir, "node_modules"));
      writeFileSync(join(dir, "app.mjs"), APP);
      await instrumentService({ dir });
      const run = spawnSync(process.execPath, ["--import", "./canary-otel.mjs", "app.mjs"], {
        cwd: dir,
        encoding: "utf8",
        timeout: 30000,
        env: {
          ...process.env,
          OTEL_SEMCONV_STABILITY_OPT_IN: "",
          OTEL_METRICS_EXPORTER: "console",
          OTEL_LOGS_EXPORTER: "none",
        },
      });
      // the metric must carry a data point, not only be declared.
      expect(run.stdout).toMatch(
        /name: 'http\.server\.request\.duration',(?:(?!dataPoints:)[\s\S])*dataPoints: \[\s*\{/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 40000);
});
