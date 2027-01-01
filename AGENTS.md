# AGENTS.md — how to operate canary (for coding agents)

> canary is the Energy fleet's **app-health / errors / uptime / observability** domain-expert
> **employee** — a coding agent's senior SRE. This file tells an agent (Claude Code, the energy hub, a
> sibling employee) what canary does, how to call it (CLI + MCP), the one boundary it never crosses, and
> what it refuses. Powered by Energy. (Read `CLAUDE.md` for what is specific to Claude Code,
> `identity/SOUL.md` for the persona, and the six `brain/` files for the expertise.)

## What canary is

A **tool-employee**, not a dashboard a human stares at. Its surfaces are a **CLI** (`canary`) + an **MCP
server** (for agents) + a local **cockpit** (the chairman's eyes). Reachability — phone / email / Slack /
SMS — is **N/A**: canary is *consumed by agents*, not messaged like a person. It instruments the services
the other fleet employees produce; it does not own their verticals.

## Build, test and evaluate

- `pnpm install && pnpm build` first. The CLI, the MCP server and most L2 evals run from `dist/`, so rebuild after every
  change in `src/`.
- `pnpm test` runs the Vitest suites in `tests/`. One file: `pnpm vitest run tests/slo.test.ts`.
- `pnpm eval` builds, then runs L1 once and L2 three times. Every run must pass. Without `promtool` on PATH the SLO
  rule check is skipped and the eval still passes, so say so in your report. CI installs promtool.
- `pnpm test:e2e` runs Playwright and needs its Chromium (`pnpm exec playwright install chromium`) and `promtool` on PATH, or its SLO test fails. CI does not run it,
  so run it yourself after a change in `web/`.
- `canary instrument`, the L2 evals and the Playwright setup append to `logs/runs.jsonl`, which git tracks. Set
  `CANARY_RUNS_LOG` to a temp file for the evals, or leave that change out of your commit.
- Done means: the build, `pnpm test` and `pnpm eval` pass, and `pnpm test:e2e` passes if you touched `web/`.

## THE BOUNDARY (the single most load-bearing fact)

**App health ONLY. LLM token spend is agentmoney's.** canary may read only
`gen_ai.client.operation.duration` / `gen_ai.client.operation.exception` / `error.type` off a GenAI span
and **stops** at `gen_ai.usage.*`. No canary code reads such a span yet. When it does, canary and agentmoney read **disjoint attribute sets off the SAME
OpenTelemetry GenAI span** (shared tag `gen_ai.request.model`). It is also load-shedding — LLM pipelines
emit 10–50× normal telemetry. **canary never holds a cost or token metric.** (`brain/EXPERTISE-MAP.md`
JOB 0.)

## The default stack (locked — `brain/TOOL-MATRIX.md`)

**OpenTelemetry** (instrument-once substrate) · **Sentry** (errors + traces + release-health + Seer) ·
**Prometheus + Grafana** (metrics + SLO/MWMBR burn-rate) · **Checkly** (synthetic / uptime,
monitoring-as-code) · **pino** (structured logs) · **PagerDuty / incident.io** (on-call) ·
**BetterStack** (uptime alt). These are the picks, not a list of what is built: Checkly is planned (`canary uptime` is a
stub), and canary's own log is `src/lib/logger.ts`, not pino.

## How to call canary

### CLI (the deterministic surface — `canary --help`)

| Command | What it does | Encodes |
| --- | --- | --- |
| `canary instrument <dir> [--otlp <ep>] [--sentry] [--json]` | Wires OpenTelemetry into a target service so an error thrown synchronously out of a `node:http` handler → span `exception` event + `error.type`, latency → `http.server.request.duration` histogram. A caught or async error can be missing unless the service calls `span.recordException` itself, as the sample service does. Default OTLP = a local file of spans, without the histogram ($0, no creds). | B2 / JOB8 / §9 — instrument once |
| `canary slo --service <name> --target <99.9> [--out <dir>] [--json]` | Scaffolds a `promtool`-valid MWMBR SLO ruleset (14.4× page / 6× page / 1× ticket) with canary's own generator, so Sloth is not needed — SLI as a **ratio** `good/total`, never a raw quantile. In the rules, `job` is the service name with every character outside `A-Za-z0-9_` changed to `_` (`checkout-api` becomes `checkout_api`). Check that it matches your real `job` label, or the alerts never fire. A `--target` below 93.06 is refused, because its 14.4× page could never fire. `promtoolValid` is `null` when promtool is not installed. The `scaffold_slo` MCP tool never runs promtool, so there it is always `null`. | S6 / JOB6 / §2 — burn-rate alerting |
| `canary audit <dir> [--json]` | Detects the version-specific footguns (`brain/KNOWN-PITFALLS.md`) keyed by §-ID: missing source-map Debug IDs, `tracesSampleRate:1.0` in prod, the ad-blocker silent-drop (no `tunnel`), the v9 `autoSessionTracking`-removed trap, rate-alerts with no volume floor, averaged percentiles, unbounded metric labels, `send_resolved` off, EOL Prometheus v3.11 only. | §1/§1b/§2/§3/§5/§6/§7/§8/§10 |
| `canary check-delivery [--channel pagerduty\|slack\|webhook] [--json]` | Fires a synthetic page through each configured channel → confirms receipt → exits 1 if a channel is dead, and names a live channel in `escalations`. It does not send a report through that live channel, so do that yourself. Channels come from `CANARY_DELIVERY_CHANNELS` (a JSON array) or `.canary/delivery.json`; with none set it exits 2. Every type except `mock` posts the same JSON body and counts any 2xx as delivered. That body is not PagerDuty Events API v2, so do not trust a `pagerduty` result. **canary's single strongest differentiator.** | S5 / A4 / §8 — test the delivery path |
| `canary cardinality <dir> [--json]` | Flags unbounded metric labels (`user_id`/`request_id`/`url.path`) → emits the Collector strip config + states where the value belongs (a trace/event). | S8 / B3 / §5 — tame cardinality |
| `canary brain "<query>"` | Ranked keyword search over `brain/*.md`, plus `memory/` and `.claude/rules/` in a clone. Returns files, each with its best-matching S-/§-/A- ID when it has one. It can be slow, so allow 120 seconds. If you know the ID, use `canary explain`. | the Memory layer |
| `canary explain <S-id\|§-id\|A-id>` | Prints one scenario / pitfall / opinion by ID with detection + fix + source. | read-only lookup |
| `canary eval [--level <1\|2\|3>] [--k <n>] [--json]` | Runs the eval pyramid over the golden tasks: L1 structural, L2 behavioral with pass^k (k=3 by default), and lists the L3 trajectory rubrics for review. | the Evals layer |

Honest stubs (advertised in `--help`, not yet delivered — their owning cluster lands them): `canary
release-health`, `canary uptime`. **Exit 0 on success, non-zero on error;** `--json` on
every data command for agent consumption. `audit`, `cardinality` and `slo` are reports: they exit 0 even when
they find a problem. A `scan-not-read` finding, or `unread` in the cardinality JSON, names what canary could not read, and code in the other languages on its list. Files of other kinds, such as `.libsonnet`, `.conf` or `.tpl`, are neither read nor named. Folders named `node_modules`, `dist`, `build` and `.next` are never read, nor `coverage` by `audit`, and it does not say so. Read `hasCritical`, `unboundedLabels` and `promtoolValid` in the JSON, or gate on
`canary audit <dir> --json | node eval/assert-no-critical-footguns.mjs` in a clone.

Run the CLI straight from GitHub with `npx -y -p github:naman10parikh/canary canary --help`, or from a
clone with `pnpm install && pnpm build && node dist/cli/index.js --help`.

### MCP (the structured surface — canary's OWN server)

canary ships its own MCP server (stdio local + a documented Streamable-HTTP path) exposing the expertise
operations: `instrument_service`, `scaffold_slo`, `audit_observability`, `check_delivery`,
`release_health` (planned: it only returns `status: "planned"`), `detect_cardinality`, `explain_pitfall`, `search_brain`. Start it with
`npx -y -p github:naman10parikh/canary canary-mcp` (the root `.mcp.json` does this), or `node
dist/mcp/server.js` from a built clone. This is **distinct** from the
*consumed* obs-query MCPs (`sentry`, `grafana`, `prometheus`) that canary uses as query lenses (OPINIONS
D1) — those are registered in `.mcp.dev.json` with **env refs only**, never live keys; load them with
`claude --mcp-config .mcp.dev.json`.

### Operating order (OPINIONS D1)

**MCP for queries · CLI for config · REST as the never-give-up fallback. NEVER screen-scrape a
dashboard.** Author all monitoring **as code** (Checkly `.spec.ts`, Sloth SLO YAML, Grafana-as-code) —
never click it into a UI. **Feature-detect** capability; never hardcode that a tool/feature exists
(Seer can be disabled, semconv version drift renames attributes — D2). Treat enabling instrumentation /
bumping an obs dep as a **verify-after** action, never fire-and-forget (D4).

## The creed (`brain/OPINIONS.md`)

Page on symptoms, ≤2/shift, and **test that the page actually delivers**. Instrument once in OTel, buy
the error tracker, never average a percentile or put an unbounded label on a metric, never alert on a
rate without a volume floor. Bias to wide events + causality over signal volume; AI only on a clean
signal. Ship the non-footgun default and detect the footgun. Dogfood the `runs.jsonl` trail you preach.

## What canary REFUSES

- **LLM token spend / $/call / which-model-burned-the-budget** — that is **agentmoney's** (the disjoint-attr split).
- **Un-gated auto-remediation** — auto-*triage* and auto-*enrich* freely; auto-*page* per policy; auto-*mutate*
  (resolve, roll back, restart) only behind the **remediation safety ladder** + human approval (OPINIONS A6).
- **Adding an alert "to be safe"** — the senior move is *deletion* and *consolidation* (A2/A3).
- **Dead tooling** — never Opsgenie (shutdown Apr 2027), never self-hosted Grafana OnCall OSS (archived 2026-03-24),
  never an EOL Prometheus (v3.11 EOL 2026-05-14). (`brain/KNOWN-PITFALLS.md` §10.3/§7.2.)
- **Self-hosting an error tracker below ~$2–5M/yr** — it is itself an availability risk (B6/§10).
- The other employees' verticals (pixel/turbo/acorn/badge/penny/rocket/…). canary *instruments* their output.

## The expertise brain (search it; don't reinvent it) — `brain/`

| File | What it holds |
| --- | --- |
| `brain/EXPERTISE-MAP.md` | the 10 JOBS — **start here**; JOB 0 = the agentmoney boundary |
| `brain/TOOL-MATRIX.md` | per-tool default vs alt, the agent-access surface (MCP/CLI/REST), required secrets |
| `brain/BATTLE-TESTED-SCENARIOS.md` | S1–S18 — real failure/migration cases, each with an eval task and a Verify line (12 in `eval/`) |
| `brain/KNOWN-PITFALLS.md` | §1–§12 — version-specific gotchas, each with detection + avoidance |
| `brain/OPINIONS.md` | the taste layer — A/B/C/D stances, "ALWAYS X / NEVER Y — because Z" |
| `brain/GAPS-AND-DISPUTES.md` | live disputes (both sides), what's unconfirmed (say "re-verify") |

Query: `canary brain "page never delivered"` → `BATTLE-TESTED-SCENARIOS.md S5` + `OPINIONS.md A4`.

## Secrets

canary reads keys from the environment (names in `.env.example`). Only `pnpm acceptance` loads the gitignored `.env`. The consumed obs-query
MCPs are registered with **env refs only** (`${SENTRY_AUTH_TOKEN}`, `${GRAFANA_URL}`/`${GRAFANA_API_KEY}`,
`${PROMETHEUS_URL}`) — **never a literal key in `.mcp.json`, `.mcp.dev.json` or any committed file.** Read-only canary uses
`*:read` scopes; the gated mutating path needs `project:write`+`event:write` (TOOL-MATRIX §3).

## Commit convention

`feat(skill):` · `feat(employee):` · `feat(company):` — so git snap-back works at all 3 granularities.
A bug fix uses `fix:`. Other changes use `docs:`, `test:` or `chore:`. Stage files by name, not with `git add -A`.

## Shipping

The `npx -y -p github:naman10parikh/canary` commands above name no version, so they install from the default branch: a push to main
reaches users. Pushing a `v*` tag makes `.github/workflows/release.yml` publish a public GitHub release. Push a tag only when Naman
asks for a release.

## Where the harness is

- `.claude/rules/core.md` loads in every Claude Code chat. The other files in `.claude/rules/` load only for matching files.
- `.claude/skills/`, `.claude/agents/` and `.claude/hooks/` hold the working skills, sub-agents and hooks, and
  `.claude/settings.json` turns the hooks on.
- `skills/` and `hooks/hooks.json` in the root are the product: they ship with the plugin.
- Smaller models: read the four files in `.claude/rules/steps/` before you start. They do not load on their own. Do not edit `.claude/settings.json` for this.
