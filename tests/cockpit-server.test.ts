import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../web/server.mjs", import.meta.url));

let child: ChildProcess;
let port = 0;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const found = (probe.address() as AddressInfo).port;
      probe.close(() => resolve(found));
    });
  });
}

/** A raw request, so the path and the headers reach the server exactly as written. */
function getStatus(path: string, headers: Record<string, string> = {}, method = "GET"): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { host: `localhost:${port}`, ...headers }, agent: false }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.once("error", reject);
    req.end();
  });
}

beforeAll(async () => {
  port = await freePort();
  child = spawn(process.execPath, [SERVER], {
    // A mock channel, so that no test here can ever page a real one.
    env: { ...process.env, CANARY_WEB_PORT: String(port), CANARY_DELIVERY_CHANNELS: '[{"name":"test","type":"mock"}]' },
    stdio: ["ignore", "pipe", "ignore"],
  });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`server exited early (${code})`)));
    child.stdout?.once("data", () => resolve());
  });
});

afterAll(() => {
  child?.kill("SIGKILL");
});

describe("cockpit static files", () => {
  it("answers 404 for a path that resolves to a folder, and stays up", async () => {
    expect(await getStatus("//x//")).toBe(404);
    expect(await getStatus("/api/health")).toBe(200);
    expect(await getStatus("/app.js")).toBe(200);
  });
});

describe("cockpit: who may ask", () => {
  it("refuses every path when Host is not a name of this computer", async () => {
    for (const host of ["evil.example", `evil.example:${port}`, `localhost.evil.example:${port}`, "127.0.0.1.evil.example", "localhost@evil.example", "192.168.1.7"])
      for (const path of ["/", "/app.js", "/api/health", "/api/runs"]) expect(await getStatus(path, { host }), `${host} ${path}`).toBe(403);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, "localhost"]) expect(await getStatus("/api/runs", { host }), host).toBe(200);
  });

  it("refuses /api and every write that a browser sends for another page", async () => {
    const foreign = [{ origin: "https://evil.example" }, { origin: "null" }, { origin: `http://localhost:${port + 1}` }, { origin: `https://localhost:${port}` },
      { origin: `http://127.0.0.1:${port}` }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }];
    for (const headers of foreign as Record<string, string>[]) {
      const from = JSON.stringify(headers);
      // Asking for the delivery view fires a page through every configured channel, so a website must not reach it.
      expect(await getStatus("/api/delivery", headers), from).toBe(403);
      expect(await getStatus("//x/api/runs", headers), `${from} by an odd path`).toBe(403);
      expect(await getStatus("/api/runs", headers, "POST"), from).toBe(403);
      expect(await getStatus("/", headers, "DELETE"), from).toBe(403);
    }
  });

  it("still answers its own page, tools without these headers, and a link to the page from elsewhere", async () => {
    for (const headers of [{}, { origin: `http://localhost:${port}`, "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "none" }] as Record<string, string>[]) {
      expect(await getStatus("/api/runs", headers)).toBe(200);
      expect(await getStatus("/api/runs", headers, "POST")).toBe(405);
    }
    for (const path of ["/", "/app.js"]) expect(await getStatus(path, { "sec-fetch-site": "cross-site" })).toBe(200);
  });
});
