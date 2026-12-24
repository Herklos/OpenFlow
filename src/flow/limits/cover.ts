// The paid providers that no daily cap covers, for `doctor` and `up`.
import { cachedCatalog } from "../catalog/cache.ts"
import type { FlowsConfig, LoadedFlow } from "../types.ts"
import { readCaps } from "./caps.ts"
import { kindOf } from "./price.ts"
import { providersUsed } from "./table.ts"

/** Each paid provider that some flow calls with no cap above it, with those flows. */
export function openProviders(root: string, config: FlowsConfig, flows: LoadedFlow[]): Map<string, Set<string>> {
  const caps = readCaps(root, config)
  if (caps.day !== undefined) return new Map()
  const catalog = cachedCatalog(root)
  const open = new Map<string, Set<string>>()
  for (const use of providersUsed(config, flows, catalog?.default)) {
    if (kindOf(config, use.adapter, use.model, catalog) === "free") continue
    if (caps.providers[use.provider] !== undefined || caps.flows[use.flow] !== undefined) continue
    if (caps.domains.some((d) => d.cap !== undefined && d.flows.includes(use.flow))) continue
    open.set(use.provider, (open.get(use.provider) ?? new Set()).add(use.flow))
  }
  return open
}

export function uncovered(root: string, config: FlowsConfig, flows: LoadedFlow[]): string[] {
  return [...openProviders(root, config, flows)].map(([provider, names]) => {
    const list = [...names].sort()
    const shown = list.length > 4 ? `${list.slice(0, 4).join(", ")} and ${list.length - 4} more` : list.join(", ")
    const open = `no daily cap covers ${provider || "opencode's default model"} (${shown}): set one with`
    return `${open} \`openflow limits set <dollars>${provider ? ` --provider ${provider}` : ""}\``
  })
}
