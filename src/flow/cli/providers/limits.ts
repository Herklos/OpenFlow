// `limits`, `limits set` and `limits off`.
import { loadFlows } from "../../def/index.ts"
import { LimitError, setChainLimit, setLimit } from "../../limits/edit.ts"
import { money } from "../../limits/gate.ts"
import { refreshCatalog } from "../../limits/refresh.ts"
import type { LevelKind } from "../../limits/levels.ts"
import { limitTable, overLine, overRows, providersUsed, type LimitRow } from "../../limits/table.ts"
import { CliError, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"

const LABEL: Record<LevelKind, string> = { all: "everything", provider: "provider", domain: "domain", flow: "flow" }

function print(context: Context, rows: LimitRow[]): void {
  const forecasts = rows.some((r) => r.forecast_usd !== undefined)
  const cells = rows.map((r) => [
    LABEL[r.level], r.name, r.day_cost_usd === null ? "-" : money(r.day_cost_usd),
    `${money(r.spent)}${r.unknown ? ` + ${r.unknown} unknown` : ""}`, r.left === null ? "-" : money(r.left),
    ...(forecasts ? [r.forecast_usd === undefined ? "-" : money(r.forecast_usd)] : []),
  ])
  const table = [["level", "name", "cap a day", "spent today", "left", ...(forecasts ? ["by midnight"] : [])], ...cells]
  const widths = table[0]!.map((_, i) => Math.max(...table.map((line) => line[i]!.length)))
  for (const line of table) context.out(line.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd())
  if (rows.some((r) => r.unknown)) context.out("unknown: attempts whose cost nobody reported; they are not in the amounts.")
  for (const r of overRows(rows)) context.out(overLine(r))
}

export const limits: Command = async (context, argv) => {
  const args = parse(argv, { domain: "string", flow: "string", provider: "string", chain: "boolean", json: "boolean" }, 0, 2, USAGE.limits)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const [action, amount] = args.args
  const scopes = (["domain", "flow", "provider"] as const).flatMap((level) => (args.text(level) === undefined ? [] : [{ level, name: args.text(level)! }]))
  if (action === undefined) {
    if (scopes.length || args.flag("chain")) throw new CliError(`usage: openflow ${USAGE.limits}`)
    const table = limitTable(root)
    if (args.flag("json")) context.out(JSON.stringify(table))
    else {
      print(context, table.rows)
      if (table.chain_cost_usd !== null) context.out(`a run and all that it sets off: ${money(table.chain_cost_usd)}`)
      if (table.rows.every((r) => r.day_cost_usd === null)) context.out("no daily cap is set: openflow limits set <dollars>")
    }
    return 0
  }
  if ((action !== "set" && action !== "off") || scopes.length + Number(args.flag("chain")) > 1 || (action === "set") !== (amount !== undefined)) throw new CliError(`usage: openflow ${USAGE.limits}`)
  const value = amount === undefined ? null : Number(amount.replace(/^\$/, ""))
  const { level, name } = (scopes[0] ?? { level: "all", name: "" }) as { level: LevelKind; name: string }
  let file: string
  try { file = args.flag("chain") ? setChainLimit(root, value) : setLimit(root, { level, name, day_cost_usd: value }) } catch (e) {
    if (e instanceof LimitError) throw new CliError(e.message)
    throw e
  }
  if (args.flag("chain")) {
    context.out(value === null ? `no limit on a run and what it sets off (${file})` : `a run and all that it sets off: ${money(value)} (${file})`)
    return 0
  }
  const what = level === "all" ? "everything" : `${level} ${name}`
  context.out(value === null ? `no daily cap on ${what} (${file})` : `${what}: ${money(value)} a day (${file})`)
  if (value !== null) {
    const flows = loadFlows(root, config)
    await refreshCatalog(root, config, flows, 0)
    if (level === "provider" && !providersUsed(config, flows).some((u) => u.provider === name)) context.err(`warning: no flow calls a model of ${name}, so this cap counts nothing yet`)
  }
  return 0
}
