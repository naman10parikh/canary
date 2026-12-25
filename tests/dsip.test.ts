import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** The G numbers named in the eval titles, such as `L1 · G1/G4 (S6)` or `# L3 · G5 (S5 / A4)`. */
function goldenTaskNumbers(): number[] {
  const ids = new Set<number>();
  for (const level of ["L1", "L2", "L3"]) {
    const dir = join(repoRoot, "eval", level);
    for (const file of readdirSync(dir)) {
      if (!/\.(test\.ts|md)$/.test(file)) continue;
      const text = readFileSync(join(dir, file), "utf8");
      for (const title of text.matchAll(/L[123] · (G\d+(?:\/G\d+)*)/g)) {
        for (const id of (title[1] ?? "").split("/")) ids.add(Number(id.slice(1)));
      }
    }
  }
  return [...ids].sort((a, b) => a - b);
}

describe("dsip.json matches the eval folders", () => {
  it("names exactly the golden tasks that exist in eval/", () => {
    const dsip = JSON.parse(readFileSync(join(repoRoot, "dsip.json"), "utf8")) as { eval: { rubric: string } };
    const range = /golden tasks G(\d+)-G(\d+)/.exec(dsip.eval.rubric);
    expect(range).not.toBeNull();
    const first = Number(range?.[1]);
    const last = Number(range?.[2]);
    const named = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    expect(named).toEqual(goldenTaskNumbers());
  });
});
