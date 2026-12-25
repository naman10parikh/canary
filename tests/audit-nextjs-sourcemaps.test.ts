import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

function flagsSourceMaps(nextConfig: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), "canary-next-"));
  try {
    writeFileSync(join(dir, "next.config.mjs"), `import { withSentryConfig } from '@sentry/nextjs';\n${nextConfig}\n`);
    writeFileSync(
      join(dir, "sentry.server.config.ts"),
      "import * as Sentry from '@sentry/nextjs';\nSentry.init({ dsn: 'x' });\n",
    );
    return runAudit(dir).findings.some((f) => f.pitfall === "missing-source-map-debug-ids");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("source maps in a Next.js app (§1.1)", () => {
  it("accepts withSentryConfig as the upload wiring", () => {
    expect(flagsSourceMaps("export default withSentryConfig({}, { org: 'o', project: 'p' });")).toBe(false);
  });

  it("still flags withSentryConfig with source maps turned off", () => {
    expect(flagsSourceMaps("export default withSentryConfig({}, { sourcemaps: { disable: true } });")).toBe(true);
  });

  it("still flags an import that is never called", () => {
    expect(flagsSourceMaps("export default {};")).toBe(true);
  });
});
