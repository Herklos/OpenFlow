// `.flows/tests/<flow>.yaml`: the shape of a test file and how it is read.
import { at, knownKeys, Problems, Reader, readYaml } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { parseWhen } from "../def/functions/dates.ts"
import { checkInputs } from "../def/index.ts"
import type { FlowDef, FlowNode, Json, Problem, RunStatus } from "../types.ts"
import { checkStep } from "./steps.ts"

export type Step = { times?: number } & (
  | { kind: "output"; output: Json }
  | { kind: "fail"; message: string; code?: string | number }
  | { kind: "choice"; choice: string; note?: string; fields?: Record<string, Json> }
  | { kind: "run" }
  /** The due date passes before anyone answers. */
  | { kind: "due" }
  | { kind: "chat"; says: string[]; choice?: string; note?: string; output?: Json }
)

export type Expect = {
  status: RunStatus
  visits?: Record<string, number>
  path?: string[]
  skipped?: string[]
  outputs?: Record<string, Json>
  /** Records there after the run: each entry is a part of one of that kind. An empty list: none of that kind. */
  records?: Record<string, Record<string, Json>[]>
}

export type Case = {
  name: string
  inputs: Record<string, Json>
  /** Keyed by node id, or `parent.child` for a node of a subflow that runs for real. */
  nodes: Record<string, Step[]>
  /** What the clock says when the run starts, in milliseconds. */
  now?: number
  /** Records there before the run, by kind. With this, record nodes without a step run for real on them. */
  records?: { kind: string; values: Record<string, Json> }[]
  expect: Expect
}

export type TestFile = { flow: string; cases: Case[]; problems: Problem[] }

const STATUSES = ["succeeded", "failed", "cancelled", "paused"] as const

/** The node a key of `nodes` names, following subflows for `a.b`. */
export function nodeAt(flows: Map<string, FlowDef>, def: FlowDef, key: string): FlowNode | undefined {
  const [head, ...rest] = key.split(".")
  const node = def.nodes.find((n) => n.id === head)
  if (!node || !rest.length) return node
  const child = node.type === "flow" ? flows.get(node.flow) : undefined
  return child ? nodeAt(flows, child, rest.join(".")) : undefined
}

function knownNode(problems: Problems, path: string, def: FlowDef, id: string) {
  knownKeys(problems, path, { [id]: null }, def.nodes.map((n) => n.id))
}

function expectation(problems: Problems, path: string, def: FlowDef, raw: Record<string, Json>): Expect {
  knownKeys(problems, path, raw, ["status", "visits", "path", "skipped", "outputs", "records"])
  const reader = new Reader(problems, path, raw)
  const expect: Expect = { status: reader.oneOf("status", STATUSES) ?? "succeeded" }
  const visits = reader.object("visits")
  if (visits) {
    knownKeys(problems, at(path, "visits"), visits, def.nodes.map((n) => n.id))
    for (const [id, n] of Object.entries(visits)) {
      if (!Number.isSafeInteger(n) || (n as number) < 0) problems.error(`${path}.visits.${id}`, "must be a whole number")
    }
    expect.visits = visits as Record<string, number>
  }
  for (const key of ["path", "skipped"] as const) {
    const list = reader.strings(key)
    if (!list) continue
    for (const id of list) knownNode(problems, at(path, key), def, id)
    expect[key] = list
  }
  const outputs = reader.object("outputs")
  if (outputs) {
    const names = def.outputs ? Object.keys(def.outputs) : def.nodes.map((n) => n.id)
    knownKeys(problems, at(path, "outputs"), outputs, names)
    expect.outputs = outputs
  }
  const records = recordLists(problems, at(path, "records"), reader.object("records"))
  if (records) expect.records = Object.fromEntries(records)
  return expect
}

function recordLists(problems: Problems, path: string, kinds: Record<string, Json> | undefined): [string, Record<string, Json>[]][] | undefined {
  return kinds && Object.entries(kinds).flatMap(([kind, list]): [string, Record<string, Json>[]][] => {
    if (Array.isArray(list) && list.every(isObject)) return [[kind, list as Record<string, Json>[]]]
    problems.error(at(path, kind), "must be a list of records, each a map of its fields")
    return []
  })
}

export function testCase(problems: Problems, path: string, flows: Map<string, FlowDef>, def: FlowDef, raw: Json): Case | undefined {
  if (!isObject(raw)) return void problems.error(path, "must be a map")
  knownKeys(problems, path, raw, ["name", "inputs", "now", "records", "nodes", "expect"])
  const reader = new Reader(problems, path, raw)
  const name = reader.string("name")
  if (!name) problems.error(at(path, "name"), "is required")
  const inputs = reader.object("inputs") ?? {}
  for (const p of checkInputs(def, inputs).problems) problems.error(at(path, p.path), p.message)
  const nodes: Case["nodes"] = {}
  for (const [key, value] of Object.entries(reader.object("nodes") ?? {})) {
    const where = `${path}.nodes.${key}`
    const node = nodeAt(flows, def, key)
    if (!node) {
      knownNode(problems, at(path, "nodes"), def, key)
      continue
    }
    const list = Array.isArray(value) ? value : [value]
    if (!list.length) problems.error(where, "needs at least one step")
    nodes[key] = list.flatMap((step, i) => checkStep(problems, Array.isArray(value) ? at(where, i) : where, node, flows, step) ?? [])
  }
  const given = reader.get("now")
  const now = typeof given === "string" ? parseWhen(given)?.at.getTime() : undefined
  if (given !== undefined && now === undefined) problems.error(at(path, "now"), 'must be a date or a datetime, such as "2026-01-31T09:00"')
  const records = recordLists(problems, at(path, "records"), reader.object("records"))?.flatMap(([kind, list]) => list.map((values) => ({ kind, values })))
  return { name: name ?? "", inputs, now, ...(records ? { records } : {}), nodes, expect: expectation(problems, at(path, "expect"), def, reader.object("expect") ?? {}) }
}

export function parseTestFile(source: string, flow: string, flows: Map<string, FlowDef>): TestFile {
  const problems = new Problems()
  const result = readTestFile(problems, source, flow, flows)
  problems.place()
  return result
}

function readTestFile(problems: Problems, source: string, flow: string, flows: Map<string, FlowDef>): TestFile {
  const result: TestFile = { flow, cases: [], problems: problems.list }
  const def = flows.get(flow)
  if (!def) {
    problems.error("", `no valid flow named "${flow}": the file name is the flow name (openflow validate)`)
    return result
  }
  const raw = readYaml(problems, source)
  if (!raw) return result
  knownKeys(problems, "", raw, ["version", "cases"])
  if (raw.version !== 1) problems.error("version", 'add "version: 1"')
  if (!Array.isArray(raw.cases) || !raw.cases.length) {
    problems.error("cases", "must be a non-empty list")
    return result
  }
  const seen = new Set<string>()
  raw.cases.forEach((item, i) => {
    const parsed = testCase(problems, `cases.${i}`, flows, def, item)
    if (!parsed) return
    if (parsed.name && seen.has(parsed.name)) problems.error(`cases.${i}.name`, `duplicate case "${parsed.name}"`)
    seen.add(parsed.name)
    result.cases.push(parsed)
  })
  return result
}
