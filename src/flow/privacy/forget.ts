// `records forget`: what it would touch, and the removal. Done by whoever holds .flows/.lock. The record itself goes
// last, so that an interrupted forget is run again and finds what is left.
import { spawnSync } from "node:child_process"
import { removeCases, traceCases } from "./cases.ts"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { gitBin, gitEnv } from "../../root.ts"
import { isObject } from "../def/expr-eval.ts"
import { readKept } from "../run/state/store.ts"
import { backlinks } from "../records/links.ts"
import { loadKinds } from "../records/kinds.ts"
import { logPath, readLog } from "../records/log.ts"
import { fileNames, kindOfId, kindDir, LOG_SUFFIX, recordPath, RecordError, readRecordFile, fit, type StoredRecord } from "../records/store.ts"
import { updateRecord } from "../records/write.ts"
import { forgottenFile, forgottenIds } from "../records/forgotten.ts"
import type { Applied } from "../run/gestures.ts"
import type { Json, KindDef, LoadedKind } from "../types.ts"
import { searched } from "./strength.ts"
import { found, foundIn, hiddenKey, type Needle } from "./match.ts"
import { stubRun } from "./stub.ts"
import { anyOf, inFile, traceFiles, traceRuns, walk } from "./trace.ts"
import { runDir } from "../run/journal.ts"
import type { FileHit, ForgetPlanPayload, Plan } from "./types.ts"

export type { Plan }

type Target = { kinds: LoadedKind[]; def: KindDef; record: StoredRecord; needles: Needle[]; short: string[] }

function target(root: string, id: string): Target {
  const kinds = loadKinds(root)
  const def = kindOfId(kinds, id)
  const read = readRecordFile(recordPath(root, def.name, id))
  if (!read) {
    const gone = forgottenIds(root).find((f) => f.id === id)
    throw new RecordError("unknown_record", gone ? `${id} was already forgotten on ${gone.at}` : `no record ${id}`)
  }
  const record: StoredRecord = "parts" in read ? fit(def, id, read.parts, read.hash).record
    : { id, kind: def.name, title: "", status: "", fields: {}, body: "", created_at: "", updated_at: "", updated_by: "", hash: read.hash }
  const { needles, short } = searched(root, kinds, def, record)
  return { kinds, def, record, needles, short }
}

const strongOf = (t: Target) => t.needles.filter((n) => !n.weak)

const STORES = [/^\.flows\/state\/flows\/.*\.json$/, /^\.flows\/state\/knowledge\//, /^\.flows\/state\/service\.log/, /^\.flows\/state\/polls\.json$/, /^\.flows\/state\/evals\//, /^\.flows\/inbox\//, /^\.flows\/evals\/results\//]

/** Other records that mention the person, as files to change by hand. */
function otherRecords(root: string, { kinds, def, record }: Target, needles: Needle[]): FileHit[] {
  return kinds.flatMap((k) => (k.def ? fileNames(root, k.name, true) : []).flatMap((name) => {
    if (k.name === def.name && (name === `${record.id}.md` || name === `${record.id}${LOG_SUFFIX}`)) return []
    const path = join(kindDir(root, k.name), name)
    const labels = inFile(needles, path)
    // A link to the record is cleared, and the log of a record that had one keeps only the id.
    if (labels.size === 1 && labels.has("record id")) return []
    return labels.size ? [{ path: relative(root, path), labels: [...labels] }] : []
  }))
}

/** Files of the project that a run gave to an agent: what they show can not always be searched (a scan, a PDF). */
function givenToAgents(root: string, runs: string[]): FileHit[] {
  const out = new Map<string, string>()
  for (const id of runs) {
    for (const path of walk(runDir(root, id)).filter((p) => p.endsWith("/attached.json"))) {
      let list: unknown
      try { list = JSON.parse(readFileSync(path, "utf8")) } catch { continue }
      for (const file of Array.isArray(list) ? list : []) {
        if (typeof file === "string" && !file.startsWith(".flows/runs/") && existsSync(join(root, file))) out.set(file, id)
      }
    }
  }
  return [...out].map(([path, id]) => ({ path, labels: [`given to an agent in ${id}`] }))
}

const tracked = (root: string) => !!spawnSync(gitBin(), ["ls-files", ".flows/records"], { cwd: root, encoding: "utf8", timeout: 8000, env: gitEnv() }).stdout?.trim()

function planOf(root: string, t: Target): Plan {
  const { def, record, kinds } = t
  const needles = strongOf(t)
  const weak = t.needles.filter((n) => n.weak)
  const files = traceFiles(root, needles)
  const stores = files.filter((f) => STORES.some((re) => re.test(f.path)))
  const links = backlinks(root, kinds, def.name, record.id).filter((l) => l.id !== record.id).map((l) => {
    const spec = kinds.find((k) => k.name === l.kind)?.def?.fields[l.field]
    return { id: l.id, field: l.field, required: !!(spec && "required" in spec && spec.required) }
  })
  const runs = traceRuns(root, needles)
  const cases = traceCases(root, needles)
  // A file that only names the record's id, such as a test with a made-up one, says nothing about the person.
  const others = files.filter((f) => !stores.includes(f) && !cases.some((c) => c.path === f.path) && f.labels.join() !== "record id")
  const given = givenToAgents(root, runs.map((r) => r.id)).filter((f) => !others.some((o) => o.path === f.path))
  const kept = [...otherRecords(root, t, needles), ...others, ...given]
  const taken = new Set([...kept, ...stores, ...cases].map((f) => f.path))
  const emptied = new Set(runs.map((r) => r.id))
  const may = weak.length ? [
    ...traceRuns(root, weak).filter((r) => !emptied.has(r.id)).map((r) => ({ path: `.flows/runs/${r.id}`, labels: r.labels })),
    ...[...traceFiles(root, weak), ...otherRecords(root, t, weak)].filter((f, i, all) => !taken.has(f.path) && all.findIndex((o) => o.path === f.path) === i),
  ] : []
  return {
    id: record.id, kind: def.name, title: record.title, values: t.needles.map(({ label, text, weak }) => ({ label, text, ...(weak ? { weak } : {}) })), short: t.short,
    history: readLog(root, def.name, record.id).entries.length, runs, stores, links, cases, kept, may,
    cancels: [...new Set(runs.flatMap((r) => r.cancel ?? []))], tracked: tracked(root),
  }
}

export const planForget = (root: string, id: string): Plan => planOf(root, target(root, id))

/** What grows by itself (the gesture that carries the hash, the service log, the index) changes nothing a person agreed to. */
const PASSING = /^\.flows\/(inbox\/|state\/knowledge\/|state\/service\.log)/

function hashOf(record: StoredRecord, plan: Plan): string {
  const { id, values, history, runs, links, kept, cancels } = plan
  const agreed = [id, record.hash, values, history, runs.map((r) => [r.id, r.going, r.sent, !!r.damaged]), plan.stores.map((f) => f.path).filter((path) => !PASSING.test(path)), links, kept.map((f) => f.path), plan.cases, cancels]
  return createHash("sha256").update(JSON.stringify(agreed)).digest("hex")
}

export const UNREACHABLE = [
  "git history, and worktrees of runs",
  "backups made with `openflow backup` or by the machine",
  "what was already sent outside: mail, webhooks, writes of a connection",
  "what the model provider keeps of the prompts, and its sessions on this machine",
]

/** Why nothing can be taken yet, or nothing. `cancel`: the runs that are going are cancelled first. */
export function blocked(plan: Plan, cancel = false): string | undefined {
  const going = cancel ? [] : plan.runs.filter((r) => r.going)
  if (going.length) return `${plan.id} is held by ${going.length === 1 ? "a run that is" : "runs that are"} not finished: ${going.map((r) => r.id).join(", ")}. Answer or cancel ${going.length === 1 ? "it" : "them"} (openflow cancel <run>), or add --cancel to cancel ${plan.cancels.join(", ")} first`
  const damaged = plan.runs.filter((r) => r.damaged)
  if (damaged.length) return `the journal of ${damaged.map((r) => r.id).join(", ")} is damaged: openflow repair <run> first, then try again`
}

function rewrite(path: string, text: string) {
  writeFileSync(`${path}.forget.tmp`, text)
  renameSync(`${path}.forget.tmp`, path)
}

function emptyStore(root: string, path: string, needles: Needle[]) {
  const full = join(root, path)
  const flow = /^\.flows\/state\/flows\/(.*)\.json$/.exec(path)?.[1]
  if (flow !== undefined) {
    const kept = readKept(root, flow)
    const values = Object.fromEntries(Object.entries(kept.values).filter(([key, value]) => !foundIn(needles, { [key]: value }).size))
    const done = Object.fromEntries(Object.entries(kept.done).map(([node, list]) => [node, list.filter((e) => !anyOf(needles, e.key))]))
    return rewrite(full, JSON.stringify({ values, done }, null, 2))
  }
  if (path === ".flows/state/polls.json") return rewrite(full, JSON.stringify(withoutPolled(JSON.parse(readFileSync(full, "utf8")) as Polled, needles), null, 2))
  if (path.startsWith(".flows/state/service.log")) {
    return rewrite(full, readFileSync(full, "utf8").split("\n").map((line) => (anyOf(needles, line) ? "(a line removed by records forget)" : line)).join("\n"))
  }
  rmSync(full, { force: true })
}

type Polled = { polls: Record<string, { seen: string[]; error?: string }>; pending: Record<string, unknown> }

function withoutPolled({ polls, pending }: Polled, needles: Needle[]): Polled {
  for (const entry of Object.values(polls)) {
    entry.seen = entry.seen.map((key) => (found(needles, key).length ? hiddenKey(key) : key))
    if (entry.error && found(needles, entry.error).length) entry.error = "(a line removed by records forget)"
  }
  return { polls, pending: Object.fromEntries(Object.entries(pending).filter(([, firing]) => !foundIn(needles, firing).size)) }
}

export type Forgotten = { id: string; kind: string; runs: string[]; stores: number; links: number; cases: string[]; left: string[] }

export type ForgetOptions = { /** The hash of the plan that was shown. */ plan?: string; /** Take evaluation cases out of their files too. */ cases?: boolean }

export function describeForget(root: string, id: string, cancel = false): ForgetPlanPayload {
  const t = target(root, id)
  const plan = planOf(root, t)
  const why = blocked(plan, cancel)
  return { ...plan, plan: hashOf(t.record, plan), unreachable: UNREACHABLE, ...(why ? { blocked: why } : {}) }
}

/** With the hash of the plan that was shown, nothing is taken when the plan is another by now. */
export function forget(root: string, id: string, now: Date, by = "owner", { plan: expected, cases = false }: ForgetOptions = {}): Forgotten {
  const t = target(root, id)
  const plan = planOf(root, t)
  const why = blocked(plan)
  if (why) throw new RecordError("run_going", why)
  const needles = strongOf(t)
  if (expected !== undefined && hashOf(t.record, plan) !== expected) throw new RecordError("plan_changed", `what forgetting ${id} touches has changed since it was shown: look at the plan again, then confirm`)
  const mark = { at: now.toISOString(), by }
  for (const run of plan.runs) stubRun(root, run.id, needles, mark)
  for (const { path } of plan.stores) emptyStore(root, path, needles)
  const writer = { root, kinds: t.kinds, by, now }
  const left = plan.kept.map((f) => f.path)
  for (const { path } of plan.cases) {
    if (cases) removeCases(root, path, needles)
    // A comment or another key of the file may still say it.
    if (!cases || (existsSync(join(root, path)) && inFile(needles, join(root, path)).size)) left.push(path)
  }
  for (const { id: from, field, required } of plan.links) {
    const def = kindOfId(t.kinds, from)
    const read = readRecordFile(recordPath(root, def.name, from))
    const value = read && "parts" in read ? (isObject(read.parts.front.fields) ? read.parts.front.fields[field] : undefined) : undefined
    const rest = Array.isArray(value) ? value.filter((v) => v !== id) : []
    try {
      if (required && !rest.length) throw new Error("required")
      updateRecord(writer, def.name, from, { fields: { [field]: rest.length ? (rest as Json) : null } })
    } catch { left.push(`${from} still links to ${id} in ${field}`) }
  }
  if (!forgottenIds(root).some((f) => f.id === id)) appendFileSync(forgottenFile(root), `${JSON.stringify({ id, kind: t.def.name, ...mark })}\n`)
  rmSync(logPath(root, t.def.name, id), { force: true })
  rmSync(recordPath(root, t.def.name, id), { force: true })
  return { id, kind: t.def.name, runs: plan.runs.map((r) => r.id), stores: plan.stores.length, links: plan.links.length, cases: cases ? plan.cases.flatMap((c) => c.cases) : [], left }
}

/** What a forget with `--cancel` has to cancel, or why it is refused before anything is cancelled. */
export function toCancel(root: string, id: string, expected?: string): string[] {
  const t = target(root, id)
  const plan = planOf(root, t)
  const why = blocked(plan, true)
  if (why) throw new RecordError("run_going", why)
  if (expected !== undefined && hashOf(t.record, plan) !== expected) throw new RecordError("plan_changed", `what forgetting ${id} touches has changed since it was shown: look at the plan again, then confirm`)
  return plan.cancels
}

export function applyForget(root: string, id: string, now: Date, options: ForgetOptions = {}): Applied {
  try {
    return { ok: true, data: forget(root, id, now, "owner", options) as unknown as Json }
  } catch (error) {
    return refusedForget(error)
  }
}

export const refusedForget = (error: unknown): Applied => ({ ok: false, error: error instanceof RecordError ? error.code : "record_failed", message: (error as Error).message })
