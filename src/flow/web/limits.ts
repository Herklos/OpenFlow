// PUT /api/flow/limits, and the providers as opencode offers them.
import { cachedCatalog, catalogOf } from "../catalog/cache.ts"
import { nextStep } from "../catalog/check.ts"
import { loadConfig, loadDomains, loadFlows } from "../def/index.ts"
import { LimitError, setChainLimit, setLimit, setOnOver, setWarnAt, type Change } from "../limits/edit.ts"
import { openProviders } from "../limits/cover.ts"
import { limitTable, providersUsed } from "../limits/table.ts"
import type { LimitsPayload, ProvidersPayload } from "./contract.ts"
import { resume } from "../run/suspend/index.ts"
import { HttpError, ok, type Reply } from "./http.ts"
import { nextMidnight } from "../limits/ledger.ts"

const STATUS = { invalid: 422, unknown: 404, conflict: 409 }
const LEVELS = ["all", "provider", "domain", "flow"]

export function saveLimit(root: string, body: Record<string, unknown>): Reply {
  if (body.on_over !== undefined) {
    const { on_over: value, base, ...rest } = body
    if ((value !== "stop" && value !== "finish") || typeof base !== "string" || Object.keys(rest).length) throw new HttpError(400, "invalid_body", "Send {on_over: \"stop\" or \"finish\", base}, with the base of the row `all`.")
    return saved(root, () => setOnOver(root, value, base))
  }
  if (body.warn_at !== undefined) {
    const { warn_at: value, base, ...rest } = body
    if (typeof value !== "number" || typeof base !== "string" || Object.keys(rest).length) throw new HttpError(400, "invalid_body", "Send {warn_at: a part from 0 to 1, base}, with the base of the row `all`.")
    return saved(root, () => setWarnAt(root, value, base))
  }
  if (body.chain_cost_usd !== undefined) {
    const { chain_cost_usd: value, base, ...rest } = body
    if ((value !== null && typeof value !== "number") || typeof base !== "string" || Object.keys(rest).length) throw new HttpError(400, "invalid_body", "Send {chain_cost_usd: number or null, base}, with the base of the row `all`.")
    return saved(root, () => setChainLimit(root, value, base))
  }
  const { level, name = "", day_cost_usd: value, base } = body
  if (typeof level !== "string" || !LEVELS.includes(level) || typeof name !== "string" || typeof base !== "string" || (value !== null && typeof value !== "number")) {
    throw new HttpError(400, "invalid_body", "Send {level, name, day_cost_usd: number or null, base}, as GET /api/flow/limits gives them.")
  }
  return saved(root, () => setLimit(root, { level, name, day_cost_usd: value, base } as Change))
}

function saved(root: string, write: () => string): Reply {
  try { write() } catch (e) {
    if (e instanceof LimitError) throw new HttpError(STATUS[e.code], e.code === "conflict" ? "limits_changed" : `${e.code}_limit`, e.message)
    throw e
  }
  return ok(limits(root))
}

/** The table with the names people gave, when the day ends, and what no cap covers. */
export function limits(root: string): LimitsPayload {
  const { config } = loadConfig(root)
  const flows = loadFlows(root, config)
  const table = limitTable(root)
  const providers = new Map(cachedCatalog(root)?.providers.map((p) => [p.id, p.name]))
  const titles = { all: new Map<string, string>(), provider: providers, flow: new Map(flows.map((f) => [f.name, f.def?.title])), domain: new Map(loadDomains(root, flows).map((d) => [d.name, d.def?.title])) }
  return {
    ...table, resets_at: new Date(nextMidnight(new Date(table.since))).toISOString(), uncovered: [...openProviders(root, config, flows).keys()],
    rows: table.rows.map((row) => { const title = titles[row.level].get(row.name); return title ? { ...row, title } : row }),
  }
}

export async function offered(root: string): Promise<Pick<ProvidersPayload, "offered" | "catalog">> {
  const { config } = loadConfig(root)
  const catalog = await catalogOf(root, config, { maxAgeMs: 5 * 60_000, timeoutMs: 10_000 }).catch(() => undefined)
  if (!catalog) return { offered: [] }
  const used = providersUsed(config, loadFlows(root, config), catalog.default)
  return {
    catalog: { at: catalog.at, source: catalog.source },
    offered: catalog.providers.map((p) => {
      const models = catalog.models.filter((m) => m.provider === p.id)
      return {
        id: p.id, name: p.name, signed_in: p.signed_in, ...(p.how ? { how: p.how } : {}), ...(p.signed_in ? {} : { next: nextStep(p.id, p) }),
        flows: [...new Set(used.filter((u) => u.provider === p.id).map((u) => u.flow))].sort(),
        models: models.map((m) => ({ ref: m.ref, context: m.context, price: m.price })),
      }
    }),
  }
}

/** POST /api/flow/providers/:id/resume: the host lets the runs that waited go on. */
export function resumeProvider(root: string, id: string): Reply {
  if (!resume(root, id)) throw new HttpError(404, "not_suspended", "This provider is not suspended.")
  return ok({ resumed: id })
}
