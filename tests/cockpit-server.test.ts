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

/** A raw GET, so the path reaches the server exactly as written. */
function getStatus(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, agent: false }, (res) => {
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
    env: { ...process.env, CANARY_WEB_PORT: String(port) },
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
