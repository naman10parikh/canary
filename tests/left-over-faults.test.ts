import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { runAudit } from "../src/audit/run.js";
import { detectCardinality } from "../src/cardinality/detect.js";
import { registerCardinality } from "../src/cli/commands/cardinality.js";
import { loadChannels, runHeartbeat, type Channel } from "../src/delivery/heartbeat.js";
import { instrumentService, parseOtlpTarget, renderBootstrap } from "../src/instrument/otel.js";
import { redactUrlCredentials } from "../src/lib/logger.js";
import { generateSloRules } from "../src/slo/sloth-gen.js";

let dir: string;
let seed = 20;
const int = (n: number): number => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
const pick = <T,>(from: T[]): T => from[int(from.length)] as T;

beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), "canary-left-"))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("--otlp with a key after the ?", () => {
  const at = (raw: string): string => renderBootstrap(parseOtlpTarget(raw), "api");
  it.each(["https://o.example.com?api_key=K1", "https://o.example.com/v1/traces?api_key=K1", "https://o.example.com/?api_key=K1"])(
    "%s keeps the key whole and puts the path before it",
    (raw) => {
      expect(at(raw)).toContain('url: "https://o.example.com/v1/traces?api_key=K1"');
      expect(at(raw)).toContain('"https://o.example.com/v1/metrics?api_key=K1"');
    },
  );
});

describe("a key in an address does not show", () => {
  const KEY = "S3cr3tK3yS3cr3tK3y99";
  it("in the path of a web address", () => {
    expect(redactUrlCredentials(`failed: https://o.example.com/v1/${KEY}/traces`)).toBe("failed: https://o.example.com/v1/[REDACTED]/traces");
    const plain = "https://o.example.com/api/v2/2026-10-11/checkout-service-in-production/run.js";
    expect(redactUrlCredentials(plain)).toBe(plain);
  });
  it("when it holds a space, in the printed result", async () => {
    const { exporter } = await instrumentService({ dir, otlp: "https://user:S3cr3t K3y@o.example.com" });
    expect(exporter).toEqual({ kind: "otlp", endpoint: "https://[REDACTED]@o.example.com" });
  });
  it.each(["S3cr3t@o.example.com", "user:S3cr3t K3y@o.example.com", "grpc://user:S3cr3t K3y@o.example.com"])(
    "in the message that refuses %s",
    (raw) => {
      let error: unknown;
      try { parseOtlpTarget(raw); } catch (e) { error = e; }
      expect(String(error) + JSON.stringify(error)).toContain("o.example.com");
      expect(String(error) + JSON.stringify(error)).not.toMatch(/S3cr3t|K3y/);
    },
  );
});

it.each(["[null]", '["pager"]', "[1]"])("delivery channels %s are refused as bad input", (raw) => {
  vi.stubEnv("CANARY_DELIVERY_CHANNELS", raw);
  try {
    expect(() => loadChannels({})).toThrow(/needs name \+ type/);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("a service name with a control character or {{ gives a summary that Prometheus reads", () => {
  const half = String.fromCharCode(0xd800); // half of a character pair
  const { yaml } = generateSloRules({ service: "api\x7f\x85" + half + " {{ x", target: 99.9 });
  expect(yaml).toContain('summary: "api    {{\\"{{\\"}} x burning');
  expect(yaml).not.toMatch(/d800|[\x7f-\x9f]/);
});

describe("labels", () => {
  const labels = (code: string): string[] => {
    writeFileSync(join(dir, "m.ts"), code);
    return detectCardinality(dir).unboundedLabels.map((f) => f.label);
  };
  it.each([
    ["requestCounter.add(1, {\n  method,\n  'user.id': id, // who\n});", ["user.id"]],
    ["hits.inc({\n  link: 'http://x', user_id: id,\n});", ["user_id"]],
    ["requestCounter.inc({ route: req.path });", ["route"]],
    ["requestCounter.inc({ route: req.path, method });", ["route"]],
    ['sum(rate(emails_sent_total{status="ok"}[5m])) by (job)', []],
    ['emails_sent_total{user_id="4"}', ["user_id"]],
    ["emailCounter.inc();", []],
    ["const emailCounter = meter.createCounter('emails_sent_total', { description: 'E-mail by path' });", []],
  ])("in %j are %j", (code, want) => expect(labels(code)).toEqual(want));
});

describe("canary says clean only for what it read", () => {
  const BAD = "new Counter({ labelNames: ['user_id'] });\n";
  const said = (root: string): string => {
    const program = new Command().exitOverride();
    registerCardinality(program);
    let out = "";
    const spies = [vi.spyOn(process.stdout, "write").mockImplementation((s) => ((out += String(s)), true)), vi.spyOn(process.stderr, "write").mockReturnValue(true)];
    program.parse(["node", "canary", "cardinality", root]);
    spies.forEach((s) => s.mockRestore());
    return out;
  };
  it("holds for 1000 folders", () => {
    const wrong: unknown[] = [];
    for (let i = 0; i < 1000; i++) {
      const root = mkdtempSync(join(dir, "scan-"));
      const files = Array.from({ length: int(4) }, (_, n) => ({
        name: `${pick(["", "sub/"])}f${n}.${pick(["ts", "mts", "cts", "yml", "py", "png"])}`,
        bad: int(3) === 0,
        state: pick(["ok", "ok", "ok", "ok", "locked", "large"]),
      }));
      const lockedFolder = int(4) === 0;
      mkdirSync(join(root, "sub"));
      for (const f of files) {
        writeFileSync(join(root, f.name), (f.bad ? BAD : "export {};\n") + (f.state === "large" ? " ".repeat(2 ** 21) : ""));
        if (f.state === "locked") chmodSync(join(root, f.name), 0);
      }
      if (lockedFolder) chmodSync(join(root, "sub"), 0);
      const code = files.filter((f) => !/py|png/.test(f.name));
      const unread = lockedFolder || code.some((f) => f.state !== "ok") || files.some((f) => f.name.endsWith(".py"));
      const clean = !unread && code.length > 0 && !code.some((f) => f.bad);
      const audit = runAudit(root).findings.length === 0;
      const cardinality = said(root).includes("clean");
      if (audit !== clean || cardinality !== clean) wrong.push({ files, lockedFolder, audit, cardinality });
      chmodSync(join(root, "sub"), 0o755);
      rmSync(root, { recursive: true, force: true });
    }
    expect(wrong.slice(0, 3)).toEqual([]);
  }, 60000);
});

it("a delivery check says delivered only when every channel took the page, and never shows an address (1000 sets)", async () => {
  const wrong: unknown[] = [];
  let answers = new Map<string, number>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const status = answers.get(new URL(url).host) ?? 0;
    if (status === 0) throw new TypeError(`Failed to reach ${url}`);
    const to = status === 302 || status === 307 ? { location: "https://login.example.com/S3cr3t" } : undefined;
    return new Response(init.body && status !== 204 ? "ok" : null, { status, headers: to });
  });
  try {
    for (let i = 0; i < 1000; i++) {
      answers = new Map([["login.example.com", pick([200, 404, 0])]]);
      const good: boolean[] = [];
      const channels = Array.from({ length: 1 + int(4) }, (_, n): Channel => {
        const status = pick([200, 200, 200, 202, 204, 302, 307, 400, 401, 404, 429, 500, 503, 0]);
        const target = pick([`https://h${n}.example.com/S3cr3t`, `https://h${n}.example.com/S3cr3t`, `https://h${n}.example.com/S3cr3t`, "S3cr3t", ""]);
        answers.set(`h${n}.example.com`, status);
        const end = status === 307 ? (answers.get("login.example.com") as number) : status;
        good.push(target.startsWith("https") && end >= 200 && end < 300);
        return { name: pick(["pager", "chat", `c${n}`]), type: pick(["webhook", "slack", "pagerduty"]), target };
      });
      const result = await runHeartbeat(channels);
      const right = result.delivered === good.every(Boolean) && String(result.channels.map((c) => c.delivered)) === String(good);
      const via = result.escalations.every((e) => result.channels.some((c) => c.name === e.viaChannel && c.delivered));
      if (!right || !via || JSON.stringify(result).includes("S3cr3t")) wrong.push({ channels, result });
    }
  } finally {
    vi.unstubAllGlobals();
  }
  expect(wrong.slice(0, 3)).toEqual([]);
}, 60000);
