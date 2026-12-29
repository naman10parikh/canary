/**
 * The audit runner — scan a directory, run every footgun detector, aggregate findings.
 *
 * Findings are keyed by §-ID with {pitfall, file, line, severity} (PLAN §4). The audit is
 * fully grep-based and offline (PLAN §9 chaos: no-network must work). The presence of any
 * `critical` finding is what the acceptance test's `assert-no-critical-footguns` gate reads.
 */

import { resolve } from "node:path";
import { scanDir } from "./scanner.js";
import { ALL_DETECTORS } from "./detectors/index.js";
import type { AuditContext, Finding } from "./types.js";

/** The structured audit result (the `--json` contract). */
export interface AuditResult {
  dir: string;
  /** every finding, sorted by §-ID then file then line. */
  findings: Finding[];
  /** count by severity. */
  summary: { critical: number; warning: number; info: number; total: number };
  /** the §-IDs that fired (deduped). */
  sectionsTriggered: string[];
  /** convenience: true if any critical finding was found. */
  hasCritical: boolean;
}

/** Run the full audit over `dir`. */
export function runAudit(dir: string): AuditResult {
  const root = resolve(dir);
  let truncated = false as boolean;
  const unread: string[] = [];
  const onLimit = (): void => {
    truncated = true;
  };
  const files = scanDir(root, onLimit, (rel) => unread.push(rel));
  const ctx: AuditContext = { root, files };

  const findings: Finding[] = [];
  for (const detector of ALL_DETECTORS) {
    findings.push(...detector.detect(ctx));
  }

  // An incomplete scan must never read as "clean".
  if (truncated) {
    findings.push({
      section: "scan",
      pitfall: "scan-truncated",
      file: ".",
      line: 0,
      severity: "warning",
      message: `The scan stopped at its file limit after ${files.length} files, so some folders were not checked. Audit the subfolders one at a time.`,
    });
  }

  if (unread.length > 0 || files.length === 0) {
    findings.push({
      section: "scan",
      pitfall: "scan-not-read",
      file: unread[0] ?? ".",
      line: 0,
      severity: "warning",
      message:
        unread.length > 0
          ? `Not checked, because canary does not read their language, could not open them, or they are over 2 MB: ${unread.slice(0, 5).join(", ")}${unread.length > 5 ? ` and ${unread.length - 5} more` : ""}.`
          : "Nothing was checked: there is no file here that canary can read.",
    });
  }

  findings.sort((a, b) => {
    if (a.section !== b.section) return a.section.localeCompare(b.section);
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    return a.line - b.line;
  });

  const summary = { critical: 0, warning: 0, info: 0, total: findings.length };
  for (const f of findings) summary[f.severity]++;

  const sectionsTriggered = [...new Set(findings.map((f) => f.section))].sort();

  return {
    dir: root,
    findings,
    summary,
    sectionsTriggered,
    hasCritical: summary.critical > 0,
  };
}
