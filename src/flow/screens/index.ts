// A screen of a flow or of a domain, resolved to the plain data a page or a terminal draws.
import { inZone, machineZone } from "../time/zone.ts"
import { createHash } from "node:crypto"
import { readFlowFile } from "../def/check.ts"
import { screenTitle } from "../def/index.ts"
import type { LoadedDomain, LoadedFlow, Screen } from "../types.ts"
import type { DomainPayload, DomainSummary, RunCounts, ScreenPayload, ScreenRef } from "../web/contract.ts"
import { board } from "./board.ts"
import { calendar } from "./calendar.ts"
import { connectors } from "./connectors.ts"
import { cardRuns, DONE, flowTitles, problemList, waitingRuns, type ScreenData } from "./data.ts"
import { documents } from "./documents.ts"
import { figures } from "./figures.ts"
import { form } from "./form.ts"
import { graph } from "./graph.ts"
import { needs, table, timeline } from "./lists.ts"
import { metrics } from "./metrics.ts"
import { records } from "./records.ts"

export { screenData, type ScreenData } from "./data.ts"

export type Owner = { kind: "flow" | "domain"; name: string }

export const flowScreens = (flow: LoadedFlow): Screen[] => flow.def?.screens ?? [{ id: "graph", type: "graph" }]

export const screenRefs = (screens: Screen[]): ScreenRef[] => screens.map((s) => ({ id: s.id, title: s.title ?? screenTitle(s.type), type: s.type }))

/** The screens and member flows of an owner; undefined when there is none. */
export function ownerOf(data: ScreenData, owner: Owner): { screens: Screen[]; flows: string[] } | undefined {
  if (owner.kind === "flow") {
    const flow = data.flows.find((f) => f.name === owner.name)
    return flow && { screens: flowScreens(flow), flows: [flow.name] }
  }
  const domain = data.domains.find((d) => d.name === owner.name)
  return domain && { screens: domain.def?.screens ?? [], flows: domain.def?.flows ?? [] }
}

/** What the address asked of a screen: `?run=` of documents, `?month=` of a calendar, `?where=` to narrow records. */
export type ScreenQuery = { run?: string; month?: string; where?: string }

/** The blocks of a dashboard with the title and type of what each shows. */
function dashboard(data: ScreenData, owner: Owner, screen: Screen & { type: "dashboard" }) {
  const refs = screenRefs(ownerOf(data, owner)?.screens ?? [])
  return {
    type: "dashboard" as const,
    blocks: screen.blocks.flatMap((block) => {
      const ref = refs.find((r) => r.id === block.screen)
      return ref ? [{ ...block, ...ref }] : []
    }),
  }
}

/** The screen's own filter stays: the address can only leave out more. */
const narrowed = <T extends { where?: string }>(screen: T, where?: string): T =>
  (where ? { ...screen, where: screen.where ? `(${screen.where}) && (${where})` : where } : screen)

/** The zone a domain or a flow goes by; undefined is the machine's. */
const zoneOfOwner = (data: ScreenData, owner: Owner): string | undefined =>
  (owner.kind === "flow" ? data.flows.find((f) => f.name === owner.name) : data.domains.find((d) => d.name === owner.name))?.def?.timezone ?? data.config.timezone

export const resolveScreen = (data: ScreenData, owner: Owner, screen: Screen, members: string[], query: ScreenQuery = {}): ScreenPayload =>
  inZone(zoneOfOwner(data, owner), () => payload(data, owner, screen, members, query))

function payload(data: ScreenData, owner: Owner, screen: Screen, members: string[], query: ScreenQuery): ScreenPayload {
  const names = screen.flows ?? members
  const scope = new Set(names)
  const report = problemList()
  const base = { owner, id: screen.id, title: screen.title ?? screenTitle(screen.type), at: new Date(data.now).toISOString(), flows: flowTitles(data, names), problems: report.list }
  switch (screen.type) {
    case "board": return { ...base, ...board(data, screen, scope, report) }
    case "graph": return { ...base, ...graph(data, screen, owner, scope, report) }
    case "timeline": return { ...base, ...timeline(data, screen, scope) }
    case "table": return { ...base, ...table(data, screen, scope, report) }
    case "needs": return { ...base, ...needs(data, scope) }
    case "connectors": return { ...base, ...connectors(data, scope) }
    case "records": return { ...base, ...records(data, narrowed(screen, query.where), report, query.month) }
    case "figures": return { ...base, ...figures(data, narrowed(screen, query.where), report) }
    case "metrics": return { ...base, ...metrics(data, screen, scope) }
    case "form": return { ...base, ...form(data, screen, screen.flow ?? (owner.kind === "flow" ? owner.name : names[0]!), report) }
    case "documents": return { ...base, ...documents(data, screen, scope, report, query.run) }
    case "calendar": return { ...base, ...calendar(data, screen, scope, report, query.month) }
    case "dashboard": return { ...base, ...dashboard(data, owner, screen) }
  }
}

function counts(data: ScreenData, flows: string[]): RunCounts {
  const runs = cardRuns(data, new Set(flows))
  const waiting = waitingRuns(data)
  const needy = runs.filter((run) => waiting.has(run.id))
  return { total: runs.length, active: runs.filter((run) => !DONE.has(run.status) && !needy.includes(run)).length, waiting: needy.length }
}

export function domainSummary(data: ScreenData, domain: LoadedDomain): DomainSummary {
  const def = domain.def
  return {
    name: domain.name, title: def?.title, description: def?.description, color: def?.color,
    flows: def?.flows ?? [], screens: screenRefs(def?.screens ?? []),
    valid: !!def, problems: domain.problems, runs: counts(data, def?.flows ?? []),
  }
}

export function domainDetail(data: ScreenData, domain: LoadedDomain): DomainPayload {
  const flows = (domain.def?.flows ?? []).map((name) => {
    const flow = data.flows.find((f) => f.name === name)!
    return { name, title: flow.def?.title, valid: !!flow.def, screens: screenRefs(flowScreens(flow)), runs: counts(data, [name]) }
  })
  // A file that does not parse is sent too, so that it can be fixed.
  const read = readFlowFile(data.root, "domains", `${domain.name}.yaml`)
  const source = "text" in read ? read.text : ""
  const hash = "text" in read ? createHash("sha256").update(source).digest("hex") : ""
  return { domain: domainSummary(data, domain), source, hash, flows, timezone: domain.def?.timezone ?? data.config.timezone ?? machineZone() }
}
