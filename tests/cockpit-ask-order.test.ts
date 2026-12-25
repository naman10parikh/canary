import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("cockpit Ask view", () => {
  it("keeps the newest answer when an older question finishes last", async () => {
    const input = { value: "" };
    const answer = { innerHTML: "" };
    const pending = new Map<string, (body: unknown) => void>();
    const context = vm.createContext({
      document: {
        querySelector: (sel: string) => (sel === "#ask-q" ? input : answer),
        querySelectorAll: () => [],
        addEventListener: () => undefined,
      },
      fetch: (url: string) =>
        new Promise((done) => {
          pending.set(url, (body) => done({ ok: true, status: 200, json: async () => body }));
        }),
    });
    vm.runInContext(readFileSync(join(process.cwd(), "web", "app.js"), "utf8"), context);
    const ask = context.ask as () => Promise<void>;

    input.value = "page never delivered";
    const older = ask();
    input.value = "S9";
    const newer = ask();

    // The server answers one request at a time, in the order they arrive.
    pending.get("/api/brain?q=page%20never%20delivered")!({ hits: [{ id: "S5", heading: "S5 heading" }] });
    await flush();
    pending.get("/api/explain?id=S9")!({ id: "S9", source: "brain", body: "body of S9" });
    await newer;
    pending.get("/api/explain?id=S5")?.({ id: "S5", source: "brain", body: "body of S5" });
    await older;

    expect(answer.innerHTML).toContain("body of S9");
    expect(answer.innerHTML).not.toContain("body of S5");
  });
});
