/** Text from the brain, the run log or a channel is shown in the cockpit, never run: the real web/app.js in a vm with a tiny
 *  stand-in DOM, on 1500 texts from a fixed seed. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const APP = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");

const PIECES = ["<", ">", '"', "'", "&", "\\", "/", " ", "\n", "=", ";", "x", "é", "表", "🦔", "run()", "');run();//", " onclick=run() ", "&lt;", "&#58;", "<img src=x onerror=", "<svg onload=",
  "<script>", "</script>", '<a href="', "javascript:", "[a](javascript:run())", "</pre>", "<!--", "<style>"];
let seed = 20261228; // mulberry32
function int(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}
const TEXTS = Array.from({ length: 1500 }, () => Array.from({ length: 1 + int(9) }, () => PIECES[int(PIECES.length)]).join(""));

type Page = Record<"loadArtifactList" | "runBrainSearch" | "loadRuns" | "loadSlo" | "loadDelivery" | "ask", () => Promise<void>> &
  Record<"openArtifact" | "readById", (name: string) => Promise<void>> & Record<"esc" | "renderMarkdownLite", (text: string) => string>;

/** The page, with these API answers and this text in its boxes. `written` gets every HTML string it writes. */
function open(answers: Record<string, unknown>, typed = "", written: string[] = [], ok = true): Page {
  const node = () => ({ value: typed, dataset: {}, setAttribute() {}, addEventListener() {}, appendChild() {}, scrollIntoView() {}, set innerHTML(html: string) { written.push(html); } });
  const context = createContext({
    document: { querySelector: node, querySelectorAll: () => [], createElement: node, addEventListener() {} },
    fetch: async (url: string) => ({ ok, status: ok ? 200 : 500, json: async () => answers[url.split("?")[0] ?? ""] }),
  });
  runInContext(APP, context);
  return context as unknown as Page;
}

describe("cockpit text from outside", () => {
  it("esc leaves nothing that HTML reads as markup, and the text still reads the same", () => {
    const { esc, renderMarkdownLite } = open({});
    const characters: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
    const read = (html: string): string => html.replace(/&(amp|lt|gt|quot|#39);/g, (e) => characters[e] ?? e);
    expect(TEXTS.filter((t) => /[<>"']|&(?!(amp|lt|gt|quot|#39);)/.test(esc(t)) || read(esc(t)) !== t).slice(0, 5)).toEqual([]);
    expect(TEXTS.filter((t) => renderMarkdownLite(`**${t}**`) !== `<strong>${esc(t)}</strong>`).slice(0, 5)).toEqual([]);
  });

  it("no view turns a value into markup", async () => {
    /** The markup characters in all that the five views write, when every value comes from next(). */
    const marks = async (next: () => string, state: string): Promise<string> => {
      const hit = () => ({ id: next(), file: next(), heading: next(), score: next() });
      const run = () => ({ ts: next(), command: next(), model: next(), durationMs: next(), "trace.id": next(), toolCalls: next(), outcome: next() });
      const channel = (delivered: boolean) => ({ name: next(), type: next(), delivered, latencyMs: next(), error: next() });
      const answers: Record<string, unknown> = {
        "/api/brain-files": { files: [next()] },
        "/api/brain-file": { markdown: next() },
        "/api/brain": { hits: [hit(), hit()] },
        "/api/explain": { id: next(), source: next(), body: next() },
        "/api/runs": { runs: [run(), run()] },
        "/api/slo": { service: next(), target: next(), budget: 0.001, sliKind: next(), recordingRules: [], alertRules: [next(), next()], yaml: next(), promtoolValid: null },
        "/api/delivery": { delivered: false, latencyMs: next(), dead: [next()], channels: [channel(true), channel(false)], escalations: [{ deadChannel: next(), viaChannel: next() }] },
      };
      if (state === "nothing found") answers["/api/brain"] = { hits: [] };
      if (state === "it fails") for (const path in answers) answers[path] = { error: next() };
      const written: string[] = [];
      const page = open(answers, state === "an ID is asked" ? "S5" : "x" + next(), written, state !== "it fails");
      for (const step of ["loadArtifactList", "runBrainSearch", "loadRuns", "loadSlo", "loadDelivery", "ask"] as const) await page[step]();
      await page.openArtifact(next());
      await page.readById(next());
      return written.join("").replace(/[^<>"']/g, "");
    };
    for (const state of ["all found", "an ID is asked", "nothing found", "it fails"]) {
      const plain = await marks(() => "x", state);
      expect(plain.length).toBeGreaterThan(50);
      for (let used = 0; used < TEXTS.length; ) expect(await marks(() => TEXTS[used++ % TEXTS.length] ?? "", state), `${state}, a value before ${used}`).toBe(plain);
    }
  });
});
