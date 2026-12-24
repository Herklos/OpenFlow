// PUT /api/flow/limits, and the providers as opencode offers them.
import { catalogOf } from "../catalog/cache.ts"
import { nextStep } from "../catalog/check.ts"
import { loadConfig } from "../def/index.ts"
import { LimitError, setLimit, type Change } from "../limits/edit.ts"
import { limitTable } from "../limits/table.ts"
import type { ProvidersPayload } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"

const STATUS = { invalid: 422, unknown: 404, conflict: 409 }
const LEVELS = ["all", "provider", "domain", "flow"]

export function saveLimit(root: string, body: Record<string, unknown>): Reply {
  const { level, name = "", day_cost_usd: value, base } = body
  if (typeof level !== "string" || !LEVELS.includes(level) || typeof name !== "string" || typeof base !== "string" || (value !== null && typeof value !== "number")) {
    throw new HttpError(400, "invalid_body", "Send {level, name, day_cost_usd: number or null, base}, as GET /api/flow/limits gives them.")
  }
  try { setLimit(root, { level, name, day_cost_usd: value, base } as Change) } catch (e) {
    if (e instanceof LimitError) throw new HttpError(STATUS[e.code], e.code === "conflict" ? "limits_changed" : `${e.code}_limit`, e.message)
    throw e
  }
  return ok(limitTable(root))
}

export async function offered(root: string): Promise<Pick<ProvidersPayload, "offered" | "catalog">> {
  const catalog = await catalogOf(root, loadConfig(root).config, { maxAgeMs: 5 * 60_000, timeoutMs: 10_000 }).catch(() => undefined)
  if (!catalog) return { offered: [] }
  return {
    catalog: { at: catalog.at, source: catalog.source },
    offered: catalog.providers.map((p) => {
      const models = catalog.models.filter((m) => m.provider === p.id)
      return {
        id: p.id, name: p.name, signed_in: p.signed_in, ...(p.how ? { how: p.how } : {}), ...(p.signed_in ? {} : { next: nextStep(p.id, p) }),
        models: models.map((m) => ({ ref: m.ref, context: m.context, price: m.price })),
      }
    }),
  }
}
