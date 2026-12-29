/**
 * `canary cardinality <dir> [--json]`
 *
 * Detect unbounded metric labels (user_id/request_id/url.path) → emit the OTel Collector
 * filter/transform config to strip them + state where the value belongs (a trace/event).
 * (PLAN §4, S8, OPINIONS B3.) Grep-based, offline.
 */

import { Command } from "commander";
import { detectCardinality, type CardinalityResult } from "../../cardinality/detect.js";
import { emitResult, runCommand, type OutputOptions } from "../../lib/cli-result.js";
import { logger } from "../../lib/logger.js";

function renderHuman(r: CardinalityResult): string {
  const limitNote =
    "  ! the scan stopped at its file limit, so some folders were not checked. Scan the subfolders one at a time.";
  const unreadNote = `  ! not checked, because canary does not read their language, could not open them, or they are over 2 MB: ${r.unread.length} file(s) or folder(s), such as ${r.unread.slice(0, 5).join(", ")}`;
  if (r.unboundedLabels.length === 0) {
    if (r.truncated) {
      return `canary cardinality → ${r.dir}\n  no unbounded metric labels in the files scanned.\n${limitNote}`;
    }
    if (r.unread.length > 0) {
      return `canary cardinality → ${r.dir}\n  no unbounded metric labels in the files scanned.\n${unreadNote}`;
    }
    if (r.filesRead === 0) return `canary cardinality → ${r.dir}\n  nothing checked: no file here that canary can read.`;
    return `canary cardinality → ${r.dir}\n  clean — no unbounded metric labels found.`;
  }
  const lines = [`canary cardinality → ${r.dir}`, `  ${r.unboundedLabels.length} unbounded label(s):`];
  for (const f of r.unboundedLabels) {
    lines.push(`  ✗ '${f.label}'  ${f.file}:${f.line}  → belongs on a ${f.belongsOn}`);
  }
  if (r.truncated) lines.push(limitNote);
  if (r.unread.length > 0) lines.push(unreadNote);
  lines.push("", "  Collector config to strip them:", r.collectorConfig);
  return lines.join("\n");
}

export function registerCardinality(program: Command): void {
  program
    .command("cardinality")
    .description(
      "Detect unbounded metric labels (user_id/request_id/url.path) → emit the Collector strip config + where the value belongs (S8).",
    )
    .argument("<dir>", "the directory to scan")
    .option("--json", "emit the result as a single JSON object")
    .action(async (dir: string, flags: OutputOptions) => {
      await runCommand("cardinality", () => {
        const result = detectCardinality(dir);
        logger.child({ cmd: "cardinality", dir }).info("cardinality scan complete", {
          unbounded: result.unboundedLabels.length,
        });
        emitResult(result, flags, renderHuman);
      });
    });
}
