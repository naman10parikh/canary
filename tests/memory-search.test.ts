import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let root: string;

/** Run the search script against a one-file brain. */
function search(query: string): string {
  const res = spawnSync("bash", [join(root, "scripts", "memory-search.sh"), query], { encoding: "utf8" });
  return res.stdout;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "canary-memory-search-"));
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "brain"));
  copyFileSync(
    resolve(__dirname, "..", "scripts", "memory-search.sh"),
    join(root, "scripts", "memory-search.sh"),
  );
  writeFileSync(join(root, "brain", "NOTES.md"), "# Releases with set-commits --auto\n\nTie maps to a release.\n");
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("memory-search.sh treats a search word as plain text", () => {
  it("finds a word that starts with dashes", () => {
    expect(search("--auto")).toContain("brain/NOTES.md (score:");
  });

  it("does not read [fix] as a set of letters", () => {
    expect(search("[fix]")).toContain("No results found");
  });
});
