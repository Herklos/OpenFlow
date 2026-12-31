// `openflow stats`: the figures as aligned tables.
import { usd } from "../limits/price.ts"
import { timeWords } from "../stats/duration.ts"
import { DEFAULT_DAYS, MAX_DAYS, projectStats } from "../stats/index.ts"
import type { StatsPair } from "../web/contract.ts"
import { CliError, oneLine, parse, projectRoot, whole, USAGE, type Command } from "./common.ts"

const duration = (ms: number | null) => (ms === null ? "-" : ms < 1000 ? `${Math.round(ms)}ms` : timeWords(ms))
const percent = (rate: number | null) => (rate === null ? "-" : `${Math.round(rate * 100)}%`)
const cost = (n: number) => usd(n, n && n < 1 ? 4 : 2)

const FIGURES: Record<StatsPair["figure"], [string, (n: number) => string]> = {
  median_ms: ["median time", duration], cost_per_success_usd: ["cost per succeeded run", cost], runs: ["runs", String],
}
const GUARDS: Record<StatsPair["guard"], string> = { first_pass_rate: "first pass", success_rate: "success" }

/** `median time 2m 0s, was 3m 0s; first pass 80%, was 90%: not a gain yet`. */
function said({ figure, now, before, guard, guard_now, guard_before, verdict }: StatsPair): string {
  const [name, write] = FIGURES[figure]
  return `${name} ${write(now)}, was ${write(before)}; ${GUARDS[guard]} ${percent(guard_now)}, was ${percent(guard_before)}: ${verdict}`
}

/** Text columns to the left, figures to the right. */
function table(head: string[], rows: string[][], text = 1): string[] {
  const all = [head, ...rows]
  const widths = head.map((_, i) => Math.max(...all.map((row) => row[i]!.length)))
  return all.map((row) => row.map((cell, i) => (i < text ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join("  ").trimEnd())
}

export const stats: Command = (context, argv) => {
  const args = parse(argv, { days: "string", flow: "string", json: "boolean" }, 0, 0, USAGE.stats)
  const root = projectRoot(context.cwd)
  const days = whole(args.text("days"), "--days") ?? DEFAULT_DAYS
  if (days < 1 || days > MAX_DAYS) throw new CliError(`--days is from 1 to ${MAX_DAYS}`)
  const flow = args.text("flow")
  const found = projectStats(root, { days, flows: flow === undefined ? undefined : [flow] })
  if (args.flag("json")) {
    context.out(JSON.stringify(found))
    return 0
  }
  if (!found.total.runs) {
    context.out(`no runs${flow === undefined ? "" : ` of ${oneLine(flow)}`} in the last ${days} days`)
    return 0
  }
  const print = (title: string, lines: string[]) => context.out(["", title, ...lines.map((line) => `  ${line}`)].join("\n"))
  context.out(`last ${days} days`)
  const rows = [...found.flows, { flow: "total", ...found.total }]
  print("flows", table(["flow", "runs", "ok", "failed", "cancelled", "active", "success", "median", "p90", "waiting", "tokens in/out", "cost", "loops", "first pass"],
    rows.map((r) => [r.flow, `${r.runs}`, `${r.succeeded}`, `${r.failed}`, `${r.cancelled}`, `${r.active}`, percent(r.success_rate), duration(r.median_ms), duration(r.p90_ms),
      duration(r.waiting_ms), `${r.input_tokens}/${r.output_tokens}`, cost(r.cost_usd), `${r.loop_rounds}`, percent(r.first_pass_rate)])))
  const pairs = rows.flatMap((r) => (r.pairs ?? []).map((pair) => `${r.flow}: ${said(pair)}`))
  if (pairs.length) print(`against the ${days} days before`, pairs)
  if (found.nodes.length) {
    print("nodes", table(["flow", "node", "runs", "visits", "attempts", "failed", "median", "p90", "waiting", "cost"],
      found.nodes.map((n) => [n.flow, n.node, `${n.runs}`, `${n.visits}`, `${n.attempts}`, `${n.failed_attempts}`, duration(n.median_ms), duration(n.p90_ms), duration(n.waiting_ms), cost(n.cost_usd)]), 2))
  }
  if (found.models.length) {
    print("models", table(["model", "attempts", "failed", "median", "p90", "tokens in/out", "cost"],
      found.models.map((m) => [oneLine(m.model, 80), `${m.attempts}`, `${m.failed_attempts}`, duration(m.median_ms), duration(m.p90_ms), `${m.input_tokens}/${m.output_tokens}`, cost(m.cost_usd)])))
  }
  return 0
}
