import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

describe("dead on-call tools (§10.3)", () => {
  it("flags an Alertmanager opsgenie_configs receiver", () => {
    const dir = mkdtempSync(join(tmpdir(), "canary-opsgenie-"));
    try {
      writeFileSync(
        join(dir, "alertmanager.yml"),
        "receivers:\n  - name: oncall\n    opsgenie_configs:\n      - api_key_file: /etc/alertmanager/key\n",
      );
      const hits = runAudit(dir).findings.filter((f) => f.pitfall === "dead-tool-opsgenie");
      expect(hits.map((f) => f.line)).toEqual([3]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
