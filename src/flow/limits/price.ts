// Whether an attempt has a price, and whose money it is.
import { priceOf, type Catalog, type Price } from "../catalog/types.ts"
import type { FlowsConfig } from "../types.ts"

const COMMAND_MAKERS: Record<string, string> = { claude: "anthropic", codex: "openai", gemini: "google" }

/** `adapter` is the name in config.yaml `providers`. */
export function providerOf(config: FlowsConfig, adapter: string, model: string | undefined): string {
  const maker = config.providers[adapter]?.type === "command" ? COMMAND_MAKERS[adapter] : undefined
  if (maker) return maker
  const at = model?.indexOf("/") ?? -1
  return at > 0 ? model!.slice(0, at) : adapter
}

/** A command provider has no price list: what it costs is only known when it says so afterwards. */
export function kindOf(config: FlowsConfig, adapter: string, model: string | undefined, catalog: Catalog | undefined): Price {
  const type = config.providers[adapter]?.type
  if (type === "command") return "unknown"
  const found = priceOf(catalog, model ?? catalog?.default)
  return found === "unknown" && type === "mock" ? "free" : found
}
