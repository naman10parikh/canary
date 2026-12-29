/**
 * Unbounded-metric-label detection (brain/KNOWN-PITFALLS.md §5, S8, OPINIONS B3).
 *
 * "NEVER put unbounded cardinality (IDs, emails, URLs, paths) on a metric. Put it on a
 * trace/event." The canonical math: method(5) × status(5) × pod_id(1k) = 25k series; add
 * user_id(1M) → 25 BILLION series. An injectable unbounded label is also a DoS surface.
 *
 * This module is the shared core for BOTH `canary cardinality` (its own command) and the
 * audit's §5.1 detector. It is grep-based (offline, no network) and emits, per finding,
 * the OTel Collector processor config to strip the offending label + where the value
 * should live instead (a trace/event).
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { OTHER_CODE } from "../audit/scanner.js";
import { CanaryError } from "../lib/cli-result.js";

/** A trace id used as a metric label: in labelNames: [...], .labels({...}) or by (...). */
const TRACE_ID_AS_LABEL =
  /(?:labelnames\s*:\s*\[[^\]]*|\.labels\(\s*\{[^}]*|\bby\s*\([^)]*)trace_?id/i;

/** The label list of a metric declaration, `labelNames: ['a', 'b']`: it may run over several lines. */
const LABEL_LIST = /labelnames\s*:\s*\[([^\]]*)/gi;

/** The label object of a metric call, `.add(1, { a: x })`: it may run over several lines too. */
const LABEL_OBJECT = /\.(?:add|record|inc|observe|labels|set|startTimer)\([^(){}]{0,200}\{[^{}]*\}/g;

/** Label-name fragments whose value space is unbounded → must not be a metric dimension. */
const UNBOUNDED_LABELS = [
  "user_id",
  "userid",
  "user.id", // the OTel attribute spelling
  "request_id",
  "requestid",
  "request.id",
  "trace_id", // on a METRIC (it belongs on the trace itself)
  "span_id", // OTel #44478
  "session_id",
  "session.id",
  "email",
  "url.path",
  "url_path",
  "path", // full request path as a label
  "pod_id",
  "pod_name",
  "instance_id",
  "ip",
  "ip_address",
];

/**
 * `ip` as its own word (ip, client_ip, clientIp, clientip, ipaddr), not the "ip" inside
 * "description" or "pipeline", which appear on ordinary metric declarations.
 */
const IP_LABEL =
  /(?<![A-Za-z])[iI][pP](?:s|v[46]|addr(?:ess)?)?(?![a-z])|[a-z]I[pP](?![a-z])|(?:client|remote|source|src|dst|user|host|peer)ip(?![a-z])/;

/** One unbounded-label finding. */
export interface CardinalityFinding {
  /** the offending label name as written. */
  label: string;
  file: string;
  line: number;
  /** where the value SHOULD live (always a trace/event). */
  belongsOn: "trace/event";
  /** the OTel Collector processor snippet to strip it. */
  collectorConfig: string;
}

/** Result of a cardinality scan. */
export interface CardinalityResult {
  dir: string;
  unboundedLabels: CardinalityFinding[];
  /** true if the scan hit its file limit and left folders unread. */
  truncated: boolean;
  /** how many files the scan read. */
  filesRead: number;
  /** files and folders that could not be read, or are over 2 MB: a clean result does not cover them. */
  unread: string[];
  /** a single combined Collector config stripping all offenders (convenience). */
  collectorConfig: string;
}

/**
 * Heuristic: a line "declares a metric label" if it sets a label-like key to one of the
 * unbounded names in a metric/label context. We match:
 *   - `labelNames: ['user_id', ...]` / `labels: { user_id }` (prom-client style)
 *   - `.labels({ user_id: ... })` / `attributes: { 'user.id': ... }` on a counter/histogram
 *   - a PromQL `by (user_id)` / `{user_id="..."}` selector on a metric
 * To cut false positives we require the line to also look metric-related OR the label to
 * be inside an explicit label list (`declared`: then `line` is only that list). `named` is the line without the
 * names of its metrics: only there does a word count as a label.
 */
function lineFlagsLabel(line: string, named: string, label: string, declared: boolean): boolean {
  const l = named.toLowerCase();
  const lab = label.toLowerCase();
  if (lab === "ip" ? !IP_LABEL.test(named) : !l.includes(lab)) return false;
  // `user.id` is an attribute name only when quoted; bare, it is a JS property read
  if (lab.endsWith(".id") && !l.includes(`'${lab}'`) && !l.includes(`"${lab}"`)) return false;
  if (declared) return true;
  // explicit label-list / labelNames / by(...) / {label="..."} contexts
  const labelContext =
    /labelnames\s*:|labels?\s*[:(]|by\s*\(|(?:^|[\w:"'`])\{\s*[a-z_][\w.]*\s*(?:=~|!~|!=|=)\s*\\?["']|histogram|counter|gauge|metric|\.observe\(|\.inc\(|\.labels\(/i.test(
      line,
    );
  // exclude obvious non-metric uses (a trace attribute, a log field, a SQL column)
  const traceOrLogContext =
    /span\.|setAttribute|trace|logger\.|console\.|select |insert |where /i.test(
      // a trace id in a metric's own label list does not make the line trace code
      TRACE_ID_AS_LABEL.test(line) ? line.replace(/trace_?id/gi, "") : line,
    );
  return labelContext && !traceOrLogContext;
}

/**
 * The labels that hold `label`, whole and in their own case (`customer_email`, `userId`): a Collector key matches a
 * whole name, letter for letter. They stand in the declared list, or in `{ a: x, b }`, `{a="x"}` and `by (a, b)`.
 * If the word is only in a value (`{ route: req.path }`), the label is that value's key. If there is no key either
 * (`.labels(req.path)`), the word itself is the best guess.
 */
function labelsAsWritten(line: string, label: string, declared: boolean): string[] {
  const name = label.replace(/\./g, "\\.");
  const place = "(?<=(?:[{,]|\\bby\\s*\\(|labels?\\s*:)\\s*";
  const quoted = `(?<=["'\`])${declared ? "" : `${place}["'\`])`}[\\w.-]*${name}[\\w.-]*(?=\\\\?["'\`])`;
  const bare = `(?<!\\w)(?=\\w)${place})\\w*${name}\\w*(?=\\s*(?:[:,)}=!]|$))`;
  const whole = line.match(new RegExp(declared ? quoted : `${quoted}|${bare}`, "gi")) ?? [];
  const placed = label === "ip" ? whole.filter((n) => IP_LABEL.test(n)) : whole;
  if (placed.length > 0) return placed;
  const inValue = new RegExp(`[{,]\\s*["'\`]?([\\w.-]+)["'\`]?\\s*:\\s*[^,{}"'\`]*(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, "gi");
  const keys = [...line.matchAll(inValue)].map((m) => m[1] ?? "");
  if (keys.length > 0) return keys;
  const found: string[] = line.match(new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, "gi")) ?? [];
  return [found.includes(label) ? label : (found[0] ?? label)];
}

/** Put each label list and label object on its first line, without its comments. Every other line keeps its number. */
function joinLabelLists(content: string): string {
  const join = (list: string): string => {
    const lines = list.split("\n");
    if (lines.length === 1) return list;
    // the `//` in 'http://...' opens no comment
    return lines.map((l) => l.replace(/(?<!:)\/\/.*|\/\*.*?\*\//g, "")).join(" ") + "\n".repeat(lines.length - 1);
  };
  return content.replace(LABEL_LIST, join).replace(LABEL_OBJECT, join);
}

/** Every line without the names and the help texts of its metrics: a word in `emails_sent_total` is not a label. */
function withoutMetricNames(line: string): string {
  return line
    .replace(/((?:counter|gauge|histogram|summary)\w*\(\s*(?:\{\s*name\s*:\s*)?)(["'`])[^"'`]*\2/gi, "$1''")
    .replace(/\b(help|description|documentation)(["']?\s*:\s*)(["'`])(?:(?!\3).)*\3/gi, "$1$2''")
    .replace(/\b(const|let|var)\s+[\w$]+(?=\s*=)/g, "$1 metric")
    .replace(/(?<![\w$.])[\w$.]+(?=\.(?:inc|add|observe|record|labels|set|startTimer)\()/g, "metric")
    .replace(/(?<![\w:])[\w:]+(?=\s*\[\d|\{\s*[a-z_][\w.]*\s*(?:=~|!~|!=|=)\s*\\?["'])/gi, "metric")
    .replace(/(?<![\w:])[\w:]+_(?:total|count|sum|bucket|seconds|bytes)(?![\w:])/gi, "metric");
}

function collectorSnippetFor(labels: string[]): string {
  const keys = labels.map((l) => `        - ${l}`).join("\n");
  return `# OTel Collector — strip unbounded label(s) BEFORE they exit the network (§5.1).
# Static drop-list is table stakes; for 2026 runtime defense add the Cardinality Guardian
# processor (HLL++) which surgically strips only the offending labels (§5.2).
processors:
  attributes/strip-unbounded:
    actions:
${keys.length > 0 ? keys.replace(/^        - /gm, "      - key: ").replace(/$/gm, "\n        action: delete").trimEnd() : "      # (no offenders)"}
# Move the high-cardinality value to a trace/event, where context belongs — not the metric.`;
}

/** Walk a dir (bounded) and collect text lines for the cardinality scan. */
function* iterLines(
  root: string,
  onLimit: () => void,
  onUnread: (rel: string) => void,
): Generator<{ rel: string; line: number; text: string }> {
  const stack = [root];
  const skip = new Set(["node_modules", ".git", "dist", "build", ".next", ".otel-out"]);
  const exts = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".yml", ".yaml", ".promql", ".rules", ".json"]);
  let fileCount = 0;
  while (stack.length > 0 && fileCount < 5000) {
    const dir = stack.pop();
    if (dir === undefined) break;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      onUnread(relative(root, dir) || ".");
      continue;
    }
    for (const entry of entries) {
      const abs = join(dir, entry);
      let st;
      try {
        st = statSync(abs);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") onUnread(relative(root, abs));
        continue;
      }
      if (st.isDirectory()) {
        if (!skip.has(entry)) stack.push(abs);
        continue;
      }
      if (!st.isFile()) continue;
      const dot = entry.lastIndexOf(".");
      if (dot < 0 || !exts.has(entry.slice(dot).toLowerCase())) {
        if (OTHER_CODE.test(entry)) onUnread(relative(root, abs));
        continue;
      }
      if (st.size > 2 * 1024 * 1024) {
        onUnread(relative(root, abs));
        continue;
      }
      let content: string;
      try {
        content = readFileSync(abs, "utf8");
      } catch {
        onUnread(relative(root, abs));
        continue;
      }
      if (content.includes("\0")) {
        onUnread(relative(root, abs));
        continue;
      }
      fileCount++;
      const rel = relative(root, abs);
      const lines = joinLabelLists(content).split("\n");
      for (let i = 0; i < lines.length; i++) {
        yield { rel, line: i + 1, text: lines[i] ?? "" };
      }
    }
  }
  if (stack.length > 0) onLimit();
}

/** Detect unbounded metric labels under `dir`. */
export function detectCardinality(dir: string): CardinalityResult {
  let st;
  try {
    st = statSync(dir);
  } catch {
    throw new CanaryError("NOT_FOUND", `cardinality target does not exist: ${dir}`, { dir });
  }
  if (!st.isDirectory()) {
    throw new CanaryError("BAD_INPUT", `cardinality target is not a directory: ${dir}`, { dir });
  }

  const findings: CardinalityFinding[] = [];
  const seenLabels = new Set<string>();
  // Dedupe near-identical hits on the SAME physical location: `user_id` and `userId`
  // (→ "userid") on one line are the same offender written two ways — reporting both reads
  // as a confusing duplicate to a user (T-user finding). Key on file+line+normalized-label
  // (underscores stripped) and keep the FIRST match, which is the more canonical UNBOUNDED_LABELS
  // entry (`user_id` precedes `userid` in the list).
  const seenAt = new Set<string>();
  const normLabel = (l: string) => l.toLowerCase().replace(/[_.]/g, "");
  let truncated = false as boolean;
  const onLimit = () => {
    truncated = true;
  };
  const read = new Set<string>();
  const unread: string[] = [];
  for (const { rel, line, text } of iterLines(dir, onLimit, (path) => unread.push(path))) {
    read.add(rel);
    // A declaration names its labels in the list: its `name` and `help` text are not labels.
    const lists = [...text.matchAll(LABEL_LIST)].map((m) => m[1]);
    const declared = lists.length > 0;
    const scope = declared ? lists.join() : text;
    const named = declared ? scope : withoutMetricNames(text);
    for (const label of UNBOUNDED_LABELS) {
      if (!lineFlagsLabel(scope, named, label, declared)) continue;
      for (const written of labelsAsWritten(named, label, declared)) {
        const dedupeKey = `${rel}:${line}:${normLabel(written)}`;
        if (seenAt.has(dedupeKey)) continue;
        seenAt.add(dedupeKey);
        findings.push({
          label: written,
          file: rel,
          line,
          belongsOn: "trace/event",
          collectorConfig: collectorSnippetFor([written]),
        });
        seenLabels.add(written);
      }
    }
  }

  return {
    dir,
    unboundedLabels: findings,
    truncated,
    filesRead: read.size,
    unread,
    collectorConfig: collectorSnippetFor([...seenLabels]),
  };
}

export { UNBOUNDED_LABELS };
