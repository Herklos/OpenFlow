// GET /api/flow/kinds, /records and /records/:id.
import { evaluate, truthy } from "../def/expr-eval.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { RECORD_ID } from "../records/fields.ts"
import { loadKinds } from "../records/kinds.ts"
import { backlinks, refsOf } from "../records/links.ts"
import { historyOf, readLog, type HistoryEntry } from "../records/log.ts"
import { queryRecords } from "../records/list.ts"
import { handleMerge } from "../records/merge/web.ts"
import { inputsRead, recordView } from "../records/query.ts"
import { listRecords, getRecord, kindOfId, RecordError, type StoredRecord } from "../records/store.ts"
import { fullRun } from "../screens/data.ts"
import type { Json, InputSpec } from "../types.ts"
import type { KindFlowsPayload, KindsPayload, RecordFlow, RecordsPayload, RecordPayload, RecordRun } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"
import type { RunIndex } from "./runs.ts"
import { flowCosts } from "../stats/cost.ts"

const LIST_MAX = 1000
const RUNS_SEARCHED = 500
const RUNS_SHOWN = 20
const HISTORY_SHOWN = 100

const view = ({ source, broken, ...record }: StoredRecord) => ({ ...record, ...(broken ? { broken } : {}) })

/** The body stays out of lists: it can be large, and one record gives it. */
/** `?inputs=` is the form's values so far, as JSON: what `inputs.<name>` in `where` reads. */
function inputsOf(text: string | undefined): Record<string, Json> {
  try {
    const value = JSON.parse(text ?? "{}") as Json
    return value && typeof value === "object" && !Array.isArray(value) ? value : {}
  } catch {
    throw new HttpError(400, "bad_request", "`inputs` must be a JSON object.")
  }
}

function list(root: string, query: URLSearchParams): RecordsPayload {
  const text = (name: string) => query.get(name) || undefined
  const asked = Number(query.get("limit") ?? LIST_MAX)
  const limit = Number.isSafeInteger(asked) && asked > 0 ? Math.min(asked, LIST_MAX * 10) : LIST_MAX
  const found = queryRecords(root, loadKinds(root), { kind: text("kind"), where: text("where"), q: text("q"), sort: text("sort"), limit, inputs: inputsOf(text("inputs")) })
  return { records: found.records.map(view).map(({ body, ...record }) => record), total: found.total, refs: refsOf(root, loadKinds(root), found.records), problems: found.problems }
}

const wroteIt = (output: unknown, id: string): boolean =>
  (Array.isArray(output) ? output.some((one) => wroteIt(one, id)) : !!output && typeof output === "object" && (output as { id?: unknown }).id === id)

/** Runs whose record nodes created, changed or deleted the record, and the ones its file names. Newest first. */
function writers(root: string, runs: RunIndex, id: string, named: (string | undefined)[]): RecordRun[] {
  const out: RecordRun[] = []
  for (const [i, summary] of runs.list().entries()) {
    if (out.length >= RUNS_SHOWN) break
    const run = i < RUNS_SEARCHED ? fullRun(root, summary.id) : undefined
    const wrote = run?.def.nodes.some((n) => n.type === "record" && n.action !== "get" && n.action !== "find" && wroteIt(run.nodes[n.id]?.output, id))
    if (wrote || named.includes(summary.id)) out.push({ id: summary.id, flow: summary.flow, title: summary.title, status: summary.status, created_at: summary.created_at })
  }
  return out
}

/** The valid flows that take a record of this kind, each with the ones of these records its `when` holds for. */
function startable(root: string, runs: RunIndex, kind: string, records: StoredRecord[]): (RecordFlow & { takes: string[] })[] {
  const out: (RecordFlow & { takes: string[] })[] = []
  const costs = flowCosts(runs.list())
  for (const { name, def, problems } of loadFlows(root, loadConfig(root).config)) {
    if (!def || problems.some((p) => p.severity === "error")) continue
    const specs = Object.entries(def.inputs)
    const found = specs.find(([, spec]) => spec.kind === kind)
    if (!found) continue
    const given = Object.fromEntries(specs.flatMap(([input, spec]) => (spec.default === undefined ? [] : [[input, spec.default]])))
    const takes = records.filter((record) => !record.broken && holds(found[1].when, record, given)).map((record) => record.id)
    if (takes.length) out.push({ name, input: found[0], takes, ...(costs.has(name) ? { cost: costs.get(name) } : {}), ...(def.title ? { title: def.title } : {}), ...(def.description ? { description: def.description } : {}) })
  }
  return out
}

/** GET /api/flow/kinds/:name/flows?ids= : what can be started for several records at once. */
export function kindFlows(root: string, runs: RunIndex, name: string, query: URLSearchParams): KindFlowsPayload {
  const kinds = loadKinds(root)
  if (!kinds.some((k) => k.name === name && k.def)) throw new HttpError(404, "unknown_kind", `There is no kind ${name.slice(0, 80)}.`)
  const ids = new Set((query.get("ids") ?? "").split(",").filter(Boolean))
  return { flows: startable(root, runs, name, listRecords(root, name, kinds).records.filter((r) => ids.has(r.id))), at_once: loadConfig(root).config.max_runs }
}

function holds(when: string | undefined, record: StoredRecord, inputs: Record<string, Json>): boolean {
  if (when === undefined) return true
  try {
    // What is not chosen yet can not rule a flow out.
    if (inputsRead(when).some((name) => inputs[name] === undefined)) return true
    return truthy(evaluate(when, { inputs, record: recordView(record) }))
  } catch {
    return false
  }
}

/** The values a change had before and after, as records, so that their links are named too. */
const past = (kind: string, history: HistoryEntry[]) => history.flatMap((entry) => Object.entries(entry.changes ?? {}).flatMap(([name, pair]) =>
  pair.map((value) => ({ kind, fields: { [name]: Array.isArray(value) ? value.filter((one) => one !== "…") : value } }))))

function one(root: string, runs: RunIndex, id: string): RecordPayload {
  if (!RECORD_ID.test(id)) throw new HttpError(404, "unknown_record", "No such record.")
  const kinds = loadKinds(root)
  const def = kindOfId(kinds, id)
  const found = getRecord(root, def, id)
  if (!found) throw new HttpError(404, "unknown_record", `There is no record ${id}.`)
  // An id that was merged away gives the record it went into.
  id = found.record.id
  const log = readLog(root, def.name, id)
  const history = historyOf(found.record, log.entries)
  const shown = history.slice(0, HISTORY_SHOWN)
  const flows = new Map(runs.list().map((run) => [run.id, run.flow]))
  return {
    record: view(found.record), kind: def, problems: [...found.problems, ...log.problems], links: backlinks(root, kinds, def.name, id), refs: refsOf(root, kinds, [found.record, ...past(def.name, shown)]),
    history: shown.map((entry) => (flows.has(entry.by) ? { ...entry, flow: flows.get(entry.by) } : entry)), history_total: history.length,
    runs: writers(root, runs, id, [found.record.source?.run, found.record.updated_by]),
    flows: startable(root, runs, found.record.kind, [found.record]).map(({ takes, ...flow }) => flow),
  }
}

function counted(root: string): KindsPayload["kinds"] {
  const kinds = loadKinds(root)
  return kinds.map((kind) => {
    if (!kind.def) return kind
    const done = new Set(kind.def.statuses.filter((s) => s.done).map((s) => s.id))
    const { records } = listRecords(root, kind.name, kinds)
    return { ...kind, count: records.length, open: records.filter((r) => !done.has(r.status)).length }
  })
}

export function handleRecords(root: string, runs: RunIndex, parts: string[], query: URLSearchParams): Reply | undefined {
  const merge = handleMerge(root, parts, query)
  if (merge) return merge
  const [head, id] = parts
  if (parts.length > 2 || (head !== "records" && (head !== "kinds" || id !== undefined))) return
  try {
    if (head === "kinds") return ok({ kinds: query.has("counts") ? counted(root) : loadKinds(root) })
    return ok(id === undefined ? list(root, query) : one(root, runs, id))
  } catch (error) {
    if (!(error instanceof RecordError)) throw error
    const status = error.code === "unknown_record" || error.code === "unknown_kind" ? 404 : error.code.startsWith("bad_") ? 400 : 422
    throw new HttpError(status, error.code, error.message)
  }
}
