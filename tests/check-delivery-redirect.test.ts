import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { runHeartbeat, type DeliveryResult } from "../src/delivery/heartbeat.js";

/** Probe a hook that answers `status` with a redirect to /next, which answers 200. */
async function probe(status: number): Promise<{ result: DeliveryResult; pages: string[] }> {
  const pages: string[] = [];
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/hook") {
        res.writeHead(status, { location: "/next" });
        res.end();
        return;
      }
      if (req.method === "POST") pages.push(body);
      res.writeHead(200);
      res.end("ok");
    });
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const addr = srv.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    const result = await runHeartbeat([
      { name: "wh", type: "webhook", target: `http://localhost:${port}/hook` },
    ]);
    return { result, pages };
  } finally {
    srv.close();
  }
}

describe("delivery heartbeat: a redirected webhook", () => {
  for (const status of [301, 302, 303]) {
    it(`is dead when a ${status} drops the page and the next address answers 200`, async () => {
      const { result, pages } = await probe(status);
      expect(pages).toEqual([]);
      expect(result.delivered).toBe(false);
      expect(result.dead).toEqual(["wh"]);
      expect(result.channels[0]?.error).toBe(`HTTP ${status}`);
    });
  }

  for (const status of [307, 308]) {
    it(`is delivered when a ${status} carries the page to the new address`, async () => {
      const { result, pages } = await probe(status);
      expect(result.delivered).toBe(true);
      expect(pages).toHaveLength(1);
      expect(JSON.parse(pages[0] ?? "{}").dedup_key).toBe("canary-heartbeat-wh");
    });
  }
});
