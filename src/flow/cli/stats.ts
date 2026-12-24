// `openflow stats`: the figures as aligned tables.
import { usd } from "../limits/price.ts"
import { DEFAULT_DAYS, MAX_DAYS, projectStats } from "../stats/index.ts"
import { CliError, oneLine, parse, projectRoot, whole, USAGE, type Command } from "./common.ts"

const duration = (ms: number | null) => {
  if (ms === null) return "-"
  if (ms < 1000) return `${Math.round(ms)}ms`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return s < 86_400 ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 86_400)}d ${Math.floor(s / 3600) % 24}h`
}
const percent = (rate: number | null) => (rate === null ? "-" : `${Math.round(rate * 100)}%`)
const cost = (n: number) => usd(n, n && n < 1 ? 4 : 2)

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
