// .flows/domains/<name>.yaml: a group of flows and the screens to follow them.
import { createHash } from "node:crypto"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import type { DomainDef, Json, LoadedDomain, LoadedFlow, Screen, LoadedKind } from "../../types.ts"
import { ID, knownKeys, Problems, Reader, readFlowFile, readYaml } from "../check.ts"
import { amount } from "../config.ts"
import { isZone, zoneProblem } from "../../time/zone.ts"
import { loadKinds } from "../../records/kinds.ts"
import { parseScreens } from "./screens.ts"

const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-z]{1,20})$/

const defaultScreens = (): Screen[] => [
  { id: "board", type: "board", columns: [] },
  { id: "graph", type: "graph" },
  { id: "needs", type: "needs" },
  { id: "connectors", type: "connectors" },
]

function build(problems: Problems, raw: Record<string, Json>, name: string, flows: LoadedFlow[], kinds?: () => LoadedKind[]): DomainDef {
  knownKeys(problems, "", raw, ["version", "name", "title", "description", "color", "flows", "screens", "budget", "timezone"])
  const top = new Reader(problems, "", raw)
  if (top.get("version") !== 1) problems.error("version", 'must be 1: add "version: 1"')
  if (top.get("name") !== undefined && top.get("name") !== name) problems.error("name", `the file name is the domain name, "${name}"`)
  const flowNames = flows.map((flow) => flow.name)
  const members = [...new Set(top.strings("flows") ?? [])]
  if (!members.length) problems.error("flows", "a domain needs at least one flow")
  members.forEach((flow, i) => { if (!flowNames.includes(flow)) problems.error(`flows.${i}`, `unknown flow "${flow}"`) })
  const nodes = new Set<string>()
  // Subflows count too: a card shows where its child runs are.
  const visit = (flow: string, seen: Set<string>) => {
    if (seen.has(flow)) return
    seen.add(flow)
    for (const node of flows.find((f) => f.name === flow)?.def?.nodes ?? []) {
      nodes.add(node.id)
      if (node.type === "flow") visit(node.flow, seen)
    }
  }
  const seen = new Set<string>()
  for (const flow of members) visit(flow, seen)
  // A flow that does not load would make every one of its nodes look unknown.
  const complete = [...seen].every((flow) => !flowNames.includes(flow) || flows.find((f) => f.name === flow)?.def)
  const screens = top.get("screens") === undefined
    ? defaultScreens()
    : parseScreens(problems, "screens", top.get("screens")!, { kind: "domain", flows: members, flowNames, nodes, kinds })
  if (!complete) {
    for (let i = problems.list.length - 1; i >= 0; i--) if (problems.list[i]!.severity === "warning") problems.list.splice(i, 1)
  }
  const def: DomainDef = { version: 1, name, flows: members, screens }
  const title = top.string("title")
  if (title !== undefined) def.title = title
  const description = top.string("description")
  if (description !== undefined) def.description = description
  const budget = top.object("budget")
  if (budget) {
    knownKeys(problems, "budget", budget, ["day_cost_usd"])
    const cap = amount(new Reader(problems, "budget", budget), "day_cost_usd")
    if (cap !== undefined) def.budget = { day_cost_usd: cap }
  }
  const timezone = top.string("timezone")
  if (timezone !== undefined) {
    if (isZone(timezone)) def.timezone = timezone
    else problems.error("timezone", zoneProblem(timezone))
  }
  const color = top.string("color")
  if (color !== undefined) {
    if (COLOR.test(color)) def.color = color
    else problems.error("color", 'must be a color name or "#rrggbb"')
  }
  return def
}

/** Without `root`, what a screen says about a kind is not checked. */
export function parseDomain(source: string, name: string, flows: LoadedFlow[], root?: string): LoadedDomain {
  const problems = new Problems()
  const domain: LoadedDomain = { name, file: `.flows/domains/${name}.yaml`, problems: problems.list, hash: createHash("sha256").update(source).digest("hex") }
  if (!ID.test(name)) problems.error("", `invalid domain name "${name}": use [a-z][a-z0-9_-]*`)
  const raw = readYaml(problems, source)
  if (!raw) return domain
  const def = build(problems, raw, name, flows, root === undefined ? undefined : () => loadKinds(root))
  if (!problems.failed) domain.def = def
  return domain
}

export function loadDomains(root: string, flows: LoadedFlow[]): LoadedDomain[] {
  let files: string[]
  try {
    files = readdirSync(join(root, ".flows", "domains")).filter((file) => file.endsWith(".yaml")).sort()
  } catch {
    return []
  }
  return files.map((file) => {
    const name = file.slice(0, -".yaml".length)
    const read = readFlowFile(root, "domains", file)
    if ("text" in read) return parseDomain(read.text, name, flows, root)
    return { name, file: `.flows/domains/${file}`, problems: [{ path: "", message: read.error, severity: "error" as const }], hash: "" }
  })
}
