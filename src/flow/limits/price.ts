// Whether an attempt has a price, and whose money it is.
import { priceOf, type Catalog, type ModelInfo, type Price } from "../catalog/types.ts"
import type { FlowsConfig, Usage } from "../types.ts"

const COMMAND_MAKERS: Record<string, string> = { claude: "anthropic", codex: "openai", gemini: "google" }

/** Money for a person: what is above zero and under a cent is not `$0.00`. */
export const usd = (n: number, digits = 2) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(digits)}`)

/** `adapter` is the name in config.yaml `providers`. */
export function providerOf(config: FlowsConfig, adapter: string, model: string | undefined): string {
  const maker = config.providers[adapter]?.type === "command" ? COMMAND_MAKERS[adapter] : undefined
  if (maker) return maker
  const at = model?.indexOf("/") ?? -1
  return at > 0 ? model!.slice(0, at) : adapter
}

/** Dollars per million tokens, when the catalog knows them. */
export function priceAt(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined): ModelInfo["price"] {
  if (config.providers[adapter]?.type === "command") return
  const ref = model ?? catalog?.default
  return catalog?.models.find((m) => m.ref === ref)?.price
}

/** A command provider has no price list: what it costs is only known when it says so afterwards. */
export function kindOf(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined): Price {
  const type = config.providers[adapter]?.type
  if (type === "command") return "unknown"
  const found = priceOf(catalog, model ?? catalog?.default)
  if (found !== "unknown" || type !== "mock") return found
  // A mock with a cost stands for a paid model, so money limits can be tried without one.
  const mock = config.providers[adapter]
  return mock?.type === "mock" && mock.cost_usd ? "priced" : "free"
}

/** What requests that were stopped have cost at a guess. Nothing for a model without a known price. */
export function cutCost(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined, cut: { input: number; output: number; cached?: number }): Usage | undefined {
  const price = priceAt(config, adapter, model, catalog)
  if (!price || !(price.input || price.output)) return
  const cached = price.cached === undefined ? 0 : Math.min(cut.cached ?? 0, cut.input)
  const cost = ((cut.input - cached) * price.input + cached * (price.cached ?? 0) + cut.output * price.output) / 1e6
  return { input_tokens: cut.input, output_tokens: cut.output, cost_usd: cost, estimated_usd: cost }
}
