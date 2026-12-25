import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAudit } from "../src/audit/run.js";

function flagsTunnel(files: Record<string, string>): boolean {
  const dir = mkdtempSync(join(tmpdir(), "canary-tunnel-"));
  try {
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return runAudit(dir).findings.some((f) => f.pitfall === "no-tunnel-browser");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const init = (body: string, pkg = "@sentry/react") =>
  `import * as Sentry from '${pkg}';\nSentry.init({\n  dsn: 'https://k@example.com/1',\n${body}});\n`;

describe("browser tunnel check (§1b.2)", () => {
  it("flags an app whose tunnel line is commented out", () => {
    expect(flagsTunnel({ "client.ts": init("  // tunnel: '/monitoring',\n") })).toBe(true);
  });

  it("flags an app when the only `tunnel:` is in a YAML file", () => {
    expect(flagsTunnel({ "client.ts": init(""), "config.yml": "tunnel: my-tunnel\n" })).toBe(true);
  });

  it("accepts tunnelRoute in a Next.js config", () => {
    const next =
      "import { withSentryConfig } from '@sentry/nextjs';\nexport default withSentryConfig({}, {\n  tunnelRoute: '/monitoring',\n});\n";
    expect(flagsTunnel({ "client.ts": init("", "@sentry/nextjs"), "next.config.mjs": next })).toBe(false);
  });

  it("accepts a real tunnel option, also on one line with the dsn", () => {
    expect(flagsTunnel({ "client.ts": init("  tunnel: '/monitoring',\n") })).toBe(false);
    const oneLine = "import * as Sentry from '@sentry/react';\nSentry.init({ dsn: 'https://k@example.com/1', tunnel: '/m' });\n";
    expect(flagsTunnel({ "client.ts": oneLine })).toBe(false);
  });
});
