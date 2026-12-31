// GET endpoints. Everything is read from the files under .flows/.
import { closeSync, fstatSync, openSync, readFileSync, readSync } from "node:fs"
import { basename, join } from "node:path"
import { afterStop } from "../down/listed.ts"
import { loadConfig, loadDomains, loadFlow, loadFlows } from "../def/index.ts"
import { caseReply, evalPlanReply, evalReply, evalsPayload } from "../evals/web.ts"
import { hostStatus } from "../host/index.ts"
import { createProviders, listSkills } from "../providers/index.ts"
import { hydrateUpTo, nodeDir } from "../run/journal.ts"
import { pollProblems } from "../host/poll/problems.ts"
import { refusedStarts } from "../host/triggers/refused.ts"
import { readEvents, readNeeds, readRun } from "../run/read.ts"
import { withChanged } from "../attach/web.ts"
import { rulesPayload } from "../rules/web.ts"
import { list as suspendedProviders } from "../run/suspend/index.ts"
import { flowCosts } from "../stats/cost.ts"
import { flowDurations } from "../stats/duration.ts"
import { DEFAULT_DAYS, MAX_DAYS, projectStats } from "../stats/index.ts"
import { domainDetail, domainSummary, ownerOf, resolveScreen, screenData, type ScreenData, type ScreenQuery } from "../screens/index.ts"
import type { LoadedFlow } from "../types.ts"
import type { SignedIn } from "../people/web.ts"
import type { DomainPayload, DomainsPayload, FlowPayload, FlowSummary, InfoPayload, LogPayload, ProvidersPayload, RunsPayload, ScreenPayload } from "./contract.ts"
import { roleRows } from "../roles/list.ts"
import { connectionRows } from "./connections.ts"
import { handleKinds } from "./kinds.ts"
import { HttpError, ok, type Reply } from "./http.ts"
import { limits, offered } from "./limits.ts"
import { configPayload } from "./config.ts"
import { packList, packPlan } from "./packs.ts"
import { nodeRead } from "./nodes.ts"
import { handlePrivacy } from "../privacy/web.ts"
import { handleRecords, kindFlows } from "./records.ts"
import { chainOf, type RunIndex } from "./runs.ts"

export const FLOW_NAME = /^[a-z][a-z0-9_-]{0,127}$/
export const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const LOG_CHUNK = 256 * 1024
/** Spilled values put back into one /events reply. */
const EVENT_FILES_MAX = 8 * 1024 * 1024
const PROVIDERS_TTL_MS = 60_000

export type ReadContext = { root: string; write: boolean; version: string; runs: RunIndex; /** Who asks. */ me?: SignedIn }

/** Who the page is for, and the people it can name. Neither their logins nor their keys. */
function signedPayload({ root, me }: ReadContext): Pick<InfoPayload, "me" | "people"> {
  const { people } = loadConfig(root).config
  if (!people) return {}
  return { me: { id: me?.person ?? null, manage: me?.manage ?? false }, people: Object.fromEntries(Object.entries(people).map(([id, { name, groups }]) => [id, { ...(name ? { name } : {}), groups }])) }
}

export const flowPath = (root: string, name: string) => join(root, ".flows", "flows", `${name}.yaml`)

export function summaries(ctx: Pick<ReadContext, "root" | "runs">): FlowSummary[] {
  const runs = ctx.runs.list()
  const costs = flowCosts(runs)
  const durations = flowDurations(ctx.root, runs)
  return loadFlows(ctx.root, loadConfig(ctx.root).config).map((flow: LoadedFlow) => {
    const own = runs.filter((r) => r.flow === flow.name)
    return {
      name: flow.name,
      title: flow.def?.title,
      description: flow.def?.description,
      nodes: flow.def?.nodes.length ?? 0,
      valid: !!flow.def && !flow.problems.some((p) => p.severity === "error"),
      problems: flow.problems,
      triggers: flow.def?.triggers.length ?? 0,
      runs: {
        total: own.length,
        active: own.filter((r) => r.status === "queued" || r.status === "running" || r.status === "paused").length,
        waiting: own.filter((r) => r.status === "waiting").length,
      },
      last: own[0],
      ...(costs.has(flow.name) ? { cost: costs.get(flow.name) } : {}),
      ...(durations.has(flow.name) ? { duration: durations.get(flow.name) } : {}),
    }
  })
}

function flowPayload(ctx: ReadContext, name: string): FlowPayload {
  if (!FLOW_NAME.test(name)) throw new HttpError(404, "unknown_flow", "No such flow.")
  const flow = loadFlow(ctx.root, loadConfig(ctx.root).config, name)
  if (!flow) throw new HttpError(404, "unknown_flow", `There is no flow named "${name}".`)
  let source = ""
  try { source = readFileSync(flowPath(ctx.root, name), "utf8") } catch { /* loadFlow reports it */ }
  return { flow, source, runs: ctx.runs.list().filter((r) => r.flow === name).slice(0, 100) }
}

function runsPayload(ctx: ReadContext, query: URLSearchParams): RunsPayload {
  const flow = query.get("flow")
  const status = query.get("status")
  const limit = Math.min(Math.max(Math.trunc(Number(query.get("limit") ?? 100)) || 100, 1), 1000)
  return { runs: ctx.runs.list().filter((r) => (!flow || r.flow === flow) && (!status || r.status === status)).slice(0, limit) }
}

function statsPayload(ctx: ReadContext, query: URLSearchParams) {
  const flow = query.get("flow")
  const days = count(query.get("days"), DEFAULT_DAYS)!
  if (days < 1 || days > MAX_DAYS) throw new HttpError(400, "invalid_query", `days is from 1 to ${MAX_DAYS}.`)
  return projectStats(ctx.root, { days, flows: flow ? [flow] : undefined })
}

function existingRun(ctx: ReadContext, id: string) {
  let run: ReturnType<typeof readRun>
  try { run = RUN_ID.test(id) ? readRun(ctx.root, id) : undefined } catch (e) {
    throw new HttpError(500, "journal_corrupt", `The journal of this run cannot be read: ${(e as Error).message}`)
  }
  if (!run) throw new HttpError(404, "unknown_run", `There is no run ${id}.`)
  return run
}

/** Length of `bytes` without a UTF-8 character that is cut off at its end. */
export function wholeLength(bytes: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const byte = bytes[bytes.length - back]!
    if ((byte & 0xc0) === 0x80) continue
    const need = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1
    return need > back ? bytes.length - back : bytes.length
  }
  return bytes.length
}

export function readLog(path: string, offset: number): LogPayload {
  let fd: number
  try { fd = openSync(path, "r") } catch { return { text: "", next: 0, size: 0 } }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) return { text: "", next: 0, size: 0 }
    const from = Math.min(offset, stat.size)
    const buffer = Buffer.alloc(Math.min(LOG_CHUNK, stat.size - from))
    const read = readSync(fd, buffer, 0, buffer.length, from)
    const length = wholeLength(buffer.subarray(0, read))
    return { text: buffer.toString("utf8", 0, length), next: from + length, size: stat.size, at: stat.mtime.toISOString() }
  } finally { closeSync(fd) }
}

function count(value: string | null, fallback?: number): number | undefined {
  if (value === null) return fallback
  const n = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n)) throw new HttpError(400, "invalid_query", "visit, index, offset and days are whole numbers.")
  return n
}

function logPayload(ctx: ReadContext, id: string, query: URLSearchParams): LogPayload {
  const run = existingRun(ctx, id)
  const node = query.get("node") ?? ""
  if (!Object.hasOwn(run.nodes, node)) throw new HttpError(404, "unknown_node", `The run has no node "${node}".`)
  const visit = count(query.get("visit"), run.nodes[node]!.visit)!
  return readLog(join(nodeDir(ctx.root, id, node, visit, count(query.get("index"))), "log.txt"), count(query.get("offset"), 0)!)
}

const providerChecks = new Map<string, { at: number; value: Promise<ProvidersPayload["providers"]> }>()

async function checkProviders(root: string): Promise<ProvidersPayload["providers"]> {
  const { config } = loadConfig(root)
  const providers = createProviders(config, { root })
  const names = Object.keys(config.providers)
  const fallback = config.default_provider ?? (names.length === 1 ? names[0] : undefined)
  return Promise.all(names.map(async (name) => {
    const provider = providers.get(name)!
    let problems: string[]
    try { problems = await provider.check?.() ?? [] } catch (e) { problems = [`${name}: ${(e as Error).message}`] }
    await provider.close?.()
    return { name, type: config.providers[name]!.type, model: config.providers[name]!.model, default: name === fallback, problems }
  }))
}

async function providersPayload(root: string): Promise<ProvidersPayload> {
  const key = `${root}\0${JSON.stringify(loadConfig(root).config.providers)}`
  let hit = providerChecks.get(key)
  if (!hit || Date.now() - hit.at > PROVIDERS_TTL_MS) providerChecks.set(key, hit = { at: Date.now(), value: checkProviders(root) })
  return { providers: await hit.value, skills: listSkills(root), knowledge: Object.keys(loadConfig(root).config.knowledge ?? {}), repositories: Object.keys(loadConfig(root).config.repositories ?? {}), suspended: suspendedProviders(root), ...await offered(root) }
}

export function screens(ctx: ReadContext): ScreenData {
  const { config } = loadConfig(ctx.root)
  const flows = loadFlows(ctx.root, config)
  return screenData({ root: ctx.root, config, flows, domains: loadDomains(ctx.root, flows), runs: ctx.runs.list() })
}

function domainsPayload(ctx: ReadContext): DomainsPayload {
  const data = screens(ctx)
  return { domains: data.domains.map((domain) => domainSummary(data, domain)) }
}

function domainPayload(ctx: ReadContext, name: string): DomainPayload {
  const data = screens(ctx)
  const domain = data.domains.find((d) => d.name === name)
  if (!domain) throw new HttpError(404, "unknown_domain", "No such domain.")
  return domainDetail(data, domain)
}

const MONTH = /^(19|20)\d\d-(0[1-9]|1[0-2])$/

function screenQuery(query: URLSearchParams): ScreenQuery {
  const run = query.get("run") ?? undefined
  const month = query.get("month") ?? undefined
  if (run !== undefined && !RUN_ID.test(run)) throw new HttpError(400, "invalid_query", "run is a run id.")
  if (month !== undefined && !MONTH.test(month)) throw new HttpError(400, "invalid_query", "month is YYYY-MM.")
  return { run, month, where: query.get("where") || undefined }
}

function screenPayload(ctx: ReadContext, kind: string, name: string, id: string, query: URLSearchParams): ScreenPayload {
  if (kind !== "flow" && kind !== "domain") throw new HttpError(404, "not_found", "Nothing is here.")
  const asked = screenQuery(query)
  const data = screens(ctx)
  const owner = { kind, name } as const
  const found = ownerOf(data, owner)
  const screen = found?.screens.find((s) => s.id === id)
  if (!found || !screen) throw new HttpError(404, found ? "unknown_screen" : `unknown_${kind}`, found ? "No such screen." : `No such ${kind}.`)
  return resolveScreen(data, owner, screen, found.flows, asked)
}

/** `parts` is the path after /api/flow/. Undefined when nothing is there. */
export async function handleRead(ctx: ReadContext, parts: string[], query: URLSearchParams): Promise<Reply | undefined> {
  const [head, id, tail] = parts
  const records = handleRecords(ctx.root, ctx.runs, parts, query)
  if (records) return records
  const privacy = handlePrivacy(ctx.root, parts, query)
  if (privacy) return privacy
  if (parts.length === 1) {
    if (head === "packs") return ok(packList(ctx.root))
    if (head === "info") {
      const host = await hostStatus(ctx.root)
      const info: InfoPayload = { project: basename(ctx.root), root: ctx.root, version: ctx.version, write: ctx.write, host, ...signedPayload(ctx) }
      return ok(info)
    }
    if (head === "flows") return ok({ flows: summaries(ctx) })
    if (head === "runs") return ok(runsPayload(ctx, query))
    if (head === "domains") return ok(domainsPayload(ctx))
    if (head === "needs") return ok({ needs: withChanged(ctx.root, readNeeds(ctx.root)), suspended: suspendedProviders(ctx.root), polls: pollProblems(ctx.root), refused: refusedStarts(ctx.root), ...afterStop(ctx.root) })
    if (head === "stats") return ok(statsPayload(ctx, query))
    if (head === "roles") return ok({ roles: roleRows(ctx.root).map((one) => one.row) })
    if (head === "limits") return ok(limits(ctx.root))
    if (head === "config") return ok(configPayload(ctx.root))
    if (head === "connections") return ok(connectionRows(ctx.root))
    if (head === "providers") return ok(await providersPayload(ctx.root))
    if (head === "evals") return ok(evalsPayload(ctx.root))
    if (head === "rules") return ok(rulesPayload(ctx.root, count(query.get("days"))))
  }
  if (parts.length === 3 && head === "packs" && tail === "plan") return packPlan(ctx.root, id!)
  if (parts.length === 2 && head === "evals") return evalReply(ctx.root, id!)
  if (parts.length === 3 && head === "evals" && tail === "plan") return evalPlanReply(ctx.root, id!, query)
  if (parts.length === 2 && head === "flows") return ok(flowPayload(ctx, id!))
  if (parts.length === 3 && head === "kinds" && parts[2] === "flows") return ok(kindFlows(ctx.root, ctx.runs, id!, query))
  if (parts.length === 2 && head === "kinds") return handleKinds(ctx.root, id!)
  if (parts.length === 2 && head === "domains") return ok(domainPayload(ctx, id!))
  if (parts.length === 4 && head === "screens") return ok(screenPayload(ctx, id!, tail!, parts[3]!, query))
  if (parts.length === 2 && head === "runs") {
    const run = existingRun(ctx, id!)
    const runs = ctx.runs.list()
    const own = runs.find((r) => r.id === run.id)
    return ok({ run, usage_total: own?.usage_total ?? run.usage, ...(own?.chain ? { chain: chainOf(runs, own) } : {}) })
  }
  if (parts.length === 3 && head === "runs" && tail === "events") {
    existingRun(ctx, id!)
    return ok({ events: hydrateUpTo(ctx.root, id!, readEvents(ctx.root, id!, count(query.get("after"), 0)), EVENT_FILES_MAX) })
  }
  if (parts.length === 5 && head === "runs" && tail === "nodes") return nodeRead(existingRun(ctx, id!), parts[3]!, parts[4]!, count(query.get("index")))
  if (parts.length === 4 && head === "runs" && tail === "case") return caseReply(ctx.root, existingRun(ctx, id!), parts[3]!, query)
  if (parts.length === 3 && head === "runs" && tail === "log") return ok(logPayload(ctx, id!, query))
}
