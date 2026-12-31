// Every level with its cap and what it has spent today: for `openflow limits` and the web page.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cachedCatalog } from "../catalog/cache.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import type { FlowsConfig, LoadedFlow, OnOver } from "../types.ts"
import { namedBy } from "../talk/node.ts"
import { readCaps } from "./caps.ts"
import { Ledger } from "./ledger.ts"
import { stillToCome } from "./forecast.ts"
import { keyOf, type LevelKind } from "./levels.ts"
import { providerOf, usd } from "./price.ts"
import { WARN_AT } from "./near.ts"
import { totalOf } from "./totals.ts"

/** `base` is the hash of the file that holds the cap: a change is refused when it is stale. */
export type LimitRow = { level: LevelKind; name: string; day_cost_usd: number | null; spent: number; left: number | null; unknown: number; base: string; forecast_usd?: number }
export type LimitTable = { since: string; unpriced: "ask" | "allow"; on_over: OnOver; warn_at: number; /** `limits.chain_cost_usd`: a run with all that it sets off. */ chain_cost_usd: number | null; rows: LimitRow[] }

/** The file that holds the cap of a level, from the project root. */
export const fileOf = (level: LevelKind, name: string): string =>
  level === "domain" ? `.flows/domains/${name}.yaml` : level === "flow" ? `.flows/flows/${name}.yaml` : ".flows/config.yaml"

export function hashOf(path: string): string {
  try { return createHash("sha256").update(readFileSync(path)).digest("hex") } catch { return "" }
}

/** The providers that the agent nodes of each flow call, fallbacks included. `provider` is "" when it is opencode's own choice. */
export function providersUsed(config: FlowsConfig, flows: LoadedFlow[], fallback?: string): { flow: string; provider: string; adapter: string; model?: string }[] {
  return flows.flatMap((flow) => (flow.def?.nodes ?? []).flatMap((node) => {
    if (node.type !== "agent") return []
    const own = node.model ?? config.providers[node.provider]?.model
    const names = [...new Set([own, ...namedBy(node)])].flatMap((m) => (m !== undefined && config.models && Object.hasOwn(config.models, m) ? config.models[m]! : [m]))
    const type = config.providers[node.provider]?.type
    return names.map((name) => {
      const model = name ?? (type === "opencode" ? fallback : undefined)
      return { flow: flow.name, provider: model === undefined && type === "opencode" ? "" : providerOf(config, node.provider, model), adapter: node.provider, model }
    })
  }))
}

export function limitTable(root: string, now: () => Date = () => new Date()): LimitTable {
  const { config } = loadConfig(root)
  const flows = loadFlows(root, config)
  const caps = readCaps(root)
  const ledger = new Ledger(root, now)
  const { since } = ledger.day()
  const entries = ledger.entries()
  const priced = { config, catalog: cachedCatalog(root) }
  const providers = [...new Set([
    ...Object.keys(caps.providers),
    ...providersUsed(config, flows, priced.catalog?.default).filter((u) => u.provider && config.providers[u.adapter]?.type !== "mock" || u.model?.includes("/")).map((u) => u.provider),
    ...entries.map((e) => providerOf(config, e.adapter, e.model)),
  ])].sort()
  const row = (level: LevelKind, name: string, cap: number | undefined): LimitRow => {
    const { spent, unknown } = totalOf(caps, { kind: level, name }, entries, priced)
    return { level, name, day_cost_usd: cap ?? null, spent, left: cap === undefined ? null : Math.max(0, cap - spent), unknown, base: hashOf(join(root, fileOf(level, name))) }
  }
  const domains = loadDomains(root, flows).map((d) => d.name)
  const rows = [
    row("all", "", caps.day),
    ...providers.map((id) => row("provider", id, caps.providers[id])),
    ...domains.map((name) => row("domain", name, caps.domains.find((d) => d.name === name)?.cap)),
    ...flows.map((f) => row("flow", f.name, caps.flows[f.name])),
  ]
  const more = stillToCome({ root, ...priced, caps, flows, now: now() }, rows.map((r) => ({ kind: r.level, name: r.name })))
  return {
    since,
    unpriced: caps.unpriced,
    on_over: config.limits?.on_over ?? "stop",
    warn_at: config.limits?.warn_at ?? WARN_AT,
    chain_cost_usd: config.limits?.chain_cost_usd ?? null,
    rows: rows.map((r) => {
      const coming = more.get(keyOf(r.level, r.name))
      return coming === undefined ? r : { ...r, forecast_usd: Math.round((r.spent + coming) * 1e6) / 1e6 }
    }),
  }
}


/** The levels that will pass their cap by midnight at this rate, or have reached it. */
type Over = { level: LevelKind; name: string; spent: number; day_cost_usd: number; forecast_usd: number }

/** For `openflow limits` and the digest. */
export function overLine(row: Over): string {
  const what = row.level === "all" ? "everything" : `${row.level} ${row.name}`
  return row.spent >= row.day_cost_usd ? `${what} has reached its cap of ${usd(row.day_cost_usd)}` : `${what} may pass its cap of ${usd(row.day_cost_usd)}: about ${usd(row.forecast_usd)} by midnight`
}

export const overRows = (rows: LimitRow[]) =>
  rows.filter((r): r is LimitRow & { day_cost_usd: number; forecast_usd: number } => r.day_cost_usd !== null && r.forecast_usd !== undefined && r.forecast_usd > r.day_cost_usd)
