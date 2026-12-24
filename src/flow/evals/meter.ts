// Every model call of an evaluation passes here: the limits are asked before it, the money is noted after it.
import { cachedCatalog } from "../catalog/cache.ts"
import type { Catalog } from "../catalog/types.ts"
import { readCaps } from "../limits/caps.ts"
import { judge } from "../limits/gate.ts"
import { Ledger, modelKey } from "../limits/ledger.ts"
import { kindOf } from "../limits/price.ts"
import { recordSpent } from "../limits/spent.ts"
import { ProviderError, type AgentProvider, type AgentResult, type FlowsConfig } from "../types.ts"

export type Tally = { calls: number; cost_usd: number; unpriced_calls: number }
export const tally = (): Tally => ({ calls: 0, cost_usd: 0, unpriced_calls: 0 })

/** Undefined: not known. A price of 0 from a model with no price list is not a price. */
export function costOf(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined, result: AgentResult): number | undefined {
  const said = result.usage?.cost_usd
  if (said !== undefined && said > 0) return said
  const kind = kindOf(config, adapter, model, catalog)
  if (kind === "free") return 0
  const price = catalog?.models.find((m) => m.ref === (model ?? catalog.default))?.price
  const { input_tokens, output_tokens } = result.usage ?? {}
  if (kind !== "priced" || !price || input_tokens === undefined || output_tokens === undefined) return
  return (input_tokens * price.input + output_tokens * price.output) / 1e6
}

export class Meter {
  readonly total = tally()
  /** The part of the attempt going on. */
  current = tally()
  stopped?: string
  private ledger: Ledger
  private options: MeterOptions

  constructor(options: MeterOptions) {
    this.options = options
    this.ledger = new Ledger(options.root)
  }

  /** Why the next call may not be made. */
  refusal(adapter: string, model: string | undefined, node: string): string | undefined {
    const { root, config, flow, maxCost, estimate, allowUnpriced } = this.options
    const spent = this.total.cost_usd
    if (maxCost !== undefined && (spent >= maxCost || spent + estimate(adapter, model) > maxCost + 1e-9)) {
      return `--max-cost $${maxCost} would be passed: $${spent.toFixed(4)} spent`
    }
    const catalog = cachedCatalog(root)
    const day = this.ledger.day()
    const grant = { day: day.since, allow: allowUnpriced ? [modelKey(adapter, model)] : [] }
    const verdict = judge({ config, catalog, caps: readCaps(root), day, entries: this.ledger.entries(), running: [], grant }, { flows: [flow], node, adapter, model })
    if (!verdict.go && !verdict.wait) return verdict.why.replace(/; resume to .*?(,|$| \()/, "; raise the cap with openflow limits$1")
  }

  wrap(adapter: string, provider: AgentProvider): AgentProvider {
    const { root, config, flow } = this.options
    return {
      name: provider.name,
      run: async (request, onEvent, signal) => {
        this.stopped ??= this.refusal(adapter, request.model, request.node)
        if (this.stopped) throw new ProviderError("eval_stopped", this.stopped, "agent", false)
        for (const sum of [this.total, this.current]) sum.calls++
        const result = await provider.run(request, onEvent, signal)
        const model = request.model ?? result.model
        const cost = costOf(config, adapter, model, cachedCatalog(root), result)
        for (const sum of [this.total, this.current]) {
          if (cost === undefined) sum.unpriced_calls++
          else sum.cost_usd += cost
        }
        recordSpent(root, { ts: new Date().toISOString(), flows: [flow], node: request.node, adapter, model, cost })
        // The engine of the throwaway project has nothing to add to it.
        return { ...result, ...(result.usage || cost !== undefined ? { usage: { ...result.usage, cost_usd: cost } } : {}) }
      },
      close: () => provider.close?.() ?? Promise.resolve(),
    }
  }
}

export type MeterOptions = {
  root: string
  config: FlowsConfig
  flow: string
  maxCost?: number
  /** Dollars the next call of this model is likely to cost; 0 when that is not known. */
  estimate: (adapter: string, model: string | undefined) => number
  /** A person saw that these have no price and said to go on. */
  allowUnpriced: boolean
}
