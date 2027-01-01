/**
 * The audit file scanner — walks a target directory once and surfaces every text file to
 * the detectors. Skips node_modules/.git/dist/build and obvious binaries. Bounded so a
 * malformed input can't hang the audit (PLAN §9 chaos: "a typed error, not a crash";
 * "no-network: the audit is grep-based, fully local").
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CanaryError } from "../lib/cli-result.js";
import type { ScannedFile } from "./types.js";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "coverage",
  ".otel-out",
]);

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".json",
  ".yml",
  ".yaml",
  ".toml",
  ".env",
  ".example",
  ".md",
  ".promql",
  ".rules",
]);

/** Code that can hold a footgun and that canary does not read: a scan names it, and never passes over it. */
export const OTHER_CODE =
  /(?:\.(?:py|go|rb|java|kts?|scala|rs|php|cs|fs|swift|exs?|erl|clj|dart|lua|cc?|cpp|hpp?|vue|svelte|astro|html?|tf|hcl|gradle|sh|bash|zsh|ps1)|^(?:Dockerfile|Containerfile)(?:\..+)?)$/i;

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2MB — skip anything larger (likely generated/binary)
const MAX_FILES = 5000; // bound the walk

function hasTextExtension(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return TEXT_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

/**
 * Recursively collect text files under `root`. `onLimit` runs if MAX_FILES left folders unread, and `onUnread` for
 * each file or folder that could not be read or is too large.
 */
export function scanDir(root: string, onLimit?: () => void, onUnread?: (rel: string) => void): ScannedFile[] {
  let rootStat;
  try {
    rootStat = statSync(root);
  } catch {
    throw new CanaryError("NOT_FOUND", `audit target does not exist: ${root}`, { root });
  }
  if (!rootStat.isDirectory()) {
    throw new CanaryError("BAD_INPUT", `audit target is not a directory: ${root}`, { root });
  }

  const out: ScannedFile[] = [];
  const stack: string[] = [root];

  while (stack.length > 0 && out.length < MAX_FILES) {
    const dir = stack.pop();
    if (dir === undefined) break;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      onUnread?.(relative(root, dir) || ".");
      continue; // unreadable dir — skip, don't crash
    }
    for (const entry of entries) {
      const abs = join(dir, entry);
      let st;
      try {
        st = statSync(abs);
      } catch (err) {
        // A link that leads nowhere holds nothing. Anything else is there, and canary may not look at it.
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") onUnread?.(relative(root, abs));
        continue;
      }
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(entry)) stack.push(abs);
        continue;
      }
      if (!st.isFile()) continue;
      if (!hasTextExtension(entry)) {
        if (OTHER_CODE.test(entry)) onUnread?.(relative(root, abs));
        continue;
      }
      if (st.size > MAX_FILE_BYTES) {
        onUnread?.(relative(root, abs));
        continue;
      }
      let content: string;
      try {
        content = readFileSync(abs, "utf8");
      } catch {
        onUnread?.(relative(root, abs));
        continue;
      }
      // UTF-16 text read as UTF-8 is full of zeros, and no detector finds a word in it
      if (content.includes("\0")) {
        onUnread?.(relative(root, abs));
        continue;
      }
      out.push({
        rel: relative(root, abs),
        abs,
        content,
        lines: content.split("\n"),
      });
    }
  }
  if (stack.length > 0) onLimit?.();
  return out;
}
