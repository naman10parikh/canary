/** Rules that must hold for any input, checked on seeded random inputs. A broken rule prints the input that broke it. */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectCardinality } from "../src/cardinality/detect.js";
import { CanaryError } from "../src/lib/cli-result.js";
import { Logger, redactUrlCredentials } from "../src/lib/logger.js";
import { generateSloRules } from "../src/slo/sloth-gen.js";

let seed = 0;
beforeEach(() => { seed = 20261227; }); // each test starts the same, so a failure repeats when it runs alone
/** The next number from 0 to 1 of a small seeded generator (mulberry32). */
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const int = (max: number): number => Math.floor(random() * max);
const pick = <T>(from: readonly T[]): T => from[int(from.length)] as T;
const many = <T>(length: number, make: () => T): T[] => Array.from({ length }, make);
function holds<T>(inputs: T[], rule: (input: T) => boolean): void {
  expect(inputs.find((input) => !rule(input)), "the input that breaks the rule").toBeUndefined();
}

describe("a key inside an address never shows in what canary logs (B8)", () => {
  const CHARS = [..."abcXYZ0189/+=_-.~!$&'()*,;:@%?#\"\\<>[]{}|^éж字ا🔑"];
  const ADDRESSES: ((key: string) => string)[] = [
    (k) => `https://tenant:${k}@otel.example.com:4318/v1/traces`,
    (k) => `https://${k}@otel.example.com`,
    (k) => `tenant:${k}@otel.example.com:4318`, // the scheme left out
    (k) => `https:/tenant:${k}@otel.example.com`, // the scheme mistyped
    (k) => `https://otel.example.com/v1/traces?api_key=${k}`,
    (k) => `otel.example.com?region=eu&token=${k}&x=1`,
  ];
  /** For each address, the log line (still one JSON object) and the run-log text of an error that quotes it. */
  function logged(addresses: string[]): string[] {
    const lines: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => lines.push(String(chunk)) > 0);
    for (const a of addresses) new Logger({ otlp: a }).error(`got: ${a}`, { details: { tried: [a] } });
    spy.mockRestore();
    return lines.map((line, i) => JSON.stringify([JSON.parse(line), redactUrlCredentials(`got: ${addresses[i]}`)]));
  }
  it("holds for 1200 keys", () => {
    const keys = many(1200, () => many(int(100) > 0 ? 8 + int(40) : 5000, () => pick(CHARS)));
    const texts = logged(keys.map((key) => pick(ADDRESSES)(key.join(""))));
    // neither the first nor the last eight characters of the key may show
    holds(texts.map((text, i) => ({ text, ends: [keys[i]?.slice(0, 8), keys[i]?.slice(-8)] })),
      ({ text, ends }) => ends.every((end) => end && !text.includes(JSON.stringify(end.join("")).slice(1, -1))));
  });
  it.each(["tenant:S3cr3tK3y@otel.example.com:4318", "https://tenant:ab/S3cr3tK3y==@otel.example.com",
    'https://tenant:ab"S3cr3tK3y@otel.example.com', "https://otel.example.com/v1/traces?api_key=S3cr3tK3y",
  ])("hides the key in %s", (address) => expect(logged([address])[0]).not.toContain("S3cr3tK3y"));
  it.each(["https://otel.example.com:4318/v1/traces", "file://./.otel-out", "/srv/pkg@1.2.3/dist"])(
    "leaves %s readable", (address) => expect(logged([address])[0]).toContain(address));
});

describe("when every request fails, all three burn-rate alerts fire (S6)", () => {
  const SERVICES = ["api", "checkout-api", "платежи", "支払い", "🚀", "null", 'a"b\\c: #d', "x".repeat(3000)];
  const TARGETS = [() => random() * 100, () => 90 + random() * 10, () => 100 - 10 ** (-12 * random()), random,
    () => -random() * 1e9, () => random() * 1e300, () => pick([0, 100, NaN, Infinity, 5e-324, 93.06])];
  it("holds for 1200 targets, or the target is refused because it must be", () => {
    holds(many(1200, () => ({ service: pick(SERVICES), target: pick(TARGETS)() })), (input) => {
      let yaml = "";
      try {
        yaml = generateSloRules(input).yaml;
      } catch (err) {
        return err instanceof CanaryError && err.code === "BAD_INPUT" && !(input.target > 93.06 && input.target < 100);
      }
      const thresholds = [...yaml.matchAll(/> \((\S+) \* (\S+)\)/g)].map((m) => Number(m[1]) * Number(m[2]));
      const job = /^ +job: (.+)$/m.exec(yaml)?.[1] ?? "null"; // YAML reads a bare null as no label at all
      return thresholds.length === 6 && thresholds.every((t) => t > 0 && t < 1) && job !== "null" &&
        yaml.includes(`{job="${job.replaceAll('"', "")}"}`);
    });
  });
  it.each([90, 0.999])("refuses the target %s, because its fast page could never fire", (target) =>
    expect(() => generateSloRules({ service: "api", target })).toThrow(/never fire/));
});

describe("the strip config names exactly the unbounded labels of a metric, each one whole (S8)", () => {
  const dir = mkdtempSync(join(tmpdir(), "canary-generated-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const IDS = ["user_id", "userId", "request_id", "session_id", "trace_id", "email", "path", "pod_name"];
  const HELP = ["Requests by path", "Time to select a shard", "Rows where a read failed", "Traces sent", "Emails"];
  const unbounded = (): string => int(4) > 0 ? pick(["", "target_", "k8s_"]) + pick(IDS) + pick(["", "s", "_hash"])
    : pick(["ip", "client_ip", "clientIp", "src_ip", "dst_ip", "ip_address"]);
  /** A metric's declaration in any layout, or a line that uses the metric. */
  function metric(labels: string[]): string {
    if (labels.length > 0 && int(2) > 0)
      return pick([`h.labels({ code: c, ${labels.map((n) => `${n}: v`).join()} }).inc();`, `sum by (le, ${labels.join()}) (x)`]);
    const [quote, gap] = [pick(["'", '"', "`"]), pick(["", " ", "\n  "])];
    const names = [...labels, ...["method", "description", "zip_code"].slice(int(4))].sort(() => random() - 0.5);
    return `new Counter({ help: '${pick(HELP)}', labelNames: [${names.map((n) => gap + quote + n + quote).join()}${gap}] })`;
  }
  /** The keys that the strip config deletes for each piece of code. Every piece takes 8 lines of one file. */
  function stripped(code: string[]): string[][] {
    writeFileSync(join(dir, "metrics.ts"), code.map((c) => c + "\n".repeat(9 - c.split("\n").length)).join(""));
    const keys: string[][] = code.map(() => []);
    for (const { line, collectorConfig } of detectCardinality(dir).unboundedLabels)
      keys[Math.floor((line - 1) / 8)]?.push(/- key: (.*)/.exec(collectorConfig)?.[1] ?? "");
    return keys.map((k) => k.sort());
  }
  it("holds for 1200 metrics", () => {
    const spell = (name: string): string => name.toLowerCase().replaceAll("_", ""); // user_id and userId count as one
    const want = many(1200, () => [...new Map(many(int(4), unbounded).map((n) => [spell(n), n])).values()].sort());
    const code = want.map((labels) => metric(labels));
    const keys = stripped(code);
    holds(want.map((labels, i) => ({ code: code[i], labels, keys: keys[i] })), (m) => String(m.keys) === String(m.labels));
  });
  it.each([
    ["new Counter({ labelNames: ['method', 'customer_email'] })", ["customer_email"]],
    ["new Counter({ labelNames: ['src_ip', 'dst_ip'] })", ["dst_ip", "src_ip"]],
    ["emailCounter.inc({ customer_email: req.userEmail });", ["customer_email"]],
    ["new Counter({ help: 'Requests by path', labelNames: ['method'] })", []],
    ["new Counter({ help: 'Time to select a shard', labelNames: ['user_id'] })", ["user_id"]],
    ["new Counter({\n  labelNames: [\n    'method', // not the path\n    'user_id',\n  ],\n})", ["user_id"]],
  ])("in %j strips %j", (code, keys) => expect(stripped([code])[0]).toEqual(keys));
});
