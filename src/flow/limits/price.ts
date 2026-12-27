// Whether an attempt has a price, and whose money it is.
import { priceOf, type Catalog, type Price } from "../catalog/types.ts"
import type { FlowsConfig } from "../types.ts"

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
export function priceAt(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined): { input: number; output: number } | undefined {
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
