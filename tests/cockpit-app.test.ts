import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const APP = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");

/** Run the SPA's loadSlo() against a stub page and return the HTML it rendered. */
async function renderSlo(promtoolValid: boolean | null): Promise<string> {
  const wrap = { innerHTML: "" };
  const body = {
    service: "sample",
    target: 99.9,
    budget: 0.001,
    sliKind: "ratio",
    recordingRules: [],
    alertRules: [],
    yaml: "groups:",
    promtoolValid,
  };
  const context = createContext({
    document: { querySelector: () => wrap, addEventListener: () => undefined },
    fetch: async () => ({ ok: true, status: 200, json: async () => body }),
  });
  runInContext(APP, context);
  await (context as unknown as { loadSlo: () => Promise<void> }).loadSlo();
  return wrap.innerHTML;
}

describe("cockpit SLO view promtool badge", () => {
  it("does not call the rules invalid when promtool is not installed", async () => {
    const html = await renderSlo(null);
    expect(html).toContain("promtool not installed");
    expect(html).not.toContain("promtool ✗");
  });

  it("still shows a real pass and a real failure", async () => {
    expect(await renderSlo(true)).toContain("promtool ✓");
    expect(await renderSlo(false)).toContain("promtool ✗");
  });
});
