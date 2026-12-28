import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";

describe("the nightly check-in with a heartbeat address that fetch cannot parse", () => {
  it("does not print the address, which holds the monitor's key", () => {
    const env = { ...process.env, CANARY_HEARTBEAT_URL: "uptime.example.com/heartbeat/S3cr3tK3y" }; // no scheme
    const { stdout } = spawnSync(process.execPath, ["scripts/dogfood-checkin.mjs"], { env, encoding: "utf8" });
    expect(stdout).toContain("Failed to parse URL from [CANARY_HEARTBEAT_URL]");
    expect(stdout).not.toContain("S3cr3tK3y");
  });
});
