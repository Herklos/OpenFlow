// The zone each flow takes from its domain. Domains are only read for this much: checking them needs the flows.
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { Problems, readFlowFile, readYaml } from "../def/check.ts"
import type { LoadedFlow } from "../types.ts"
import { isZone } from "./zone.ts"

function zonedDomains(root: string): { domain: string; zone: string; flows: unknown[] }[] {
  let files: string[]
  try { files = readdirSync(join(root, ".flows", "domains")).filter((file) => file.endsWith(".yaml")).sort() } catch { return [] }
  return files.flatMap((file) => {
    const read = readFlowFile(root, "domains", file)
    const raw = "text" in read ? readYaml(new Problems(), read.text) : undefined
    const { timezone, flows } = raw ?? {}
    return typeof timezone === "string" && isZone(timezone) && Array.isArray(flows) ? [{ domain: file.slice(0, -".yaml".length), zone: timezone, flows }] : []
  })
}

/** Of two domains of a flow that say different zones, the first by name counts. */
export function zoneFlows(root: string, flows: LoadedFlow[]): void {
  const domains = zonedDomains(root)
  if (!domains.length) return
  for (const flow of flows) {
    if (!flow.def) continue
    const [first, ...rest] = domains.filter((one) => one.flows.includes(flow.name))
    if (!first) continue
    flow.def.timezone = first.zone
    const other = rest.find((one) => one.zone !== first.zone)
    if (other) flow.problems.push({ path: "", message: `domains "${first.domain}" (${first.zone}) and "${other.domain}" (${other.zone}) both hold this flow: ${first.zone} is used; give them one timezone`, severity: "warning" })
  }
}
