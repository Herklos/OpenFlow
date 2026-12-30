// The flow as the edit model reads it, complete enough to draw while the file still has problems.
import type { FlowDef, FlowEdge, FlowNode, InputSpec, NodeType, WaitFor } from "../../../../../src/flow/types.ts"
import { isRaw, read, type Raw } from "./doc.ts"
import { edgeList } from "./edges.ts"

export type Entry = { id: string; raw: Raw; effective: Raw }
export type Model = { data: Raw; nodes: Entry[]; def: FlowDef }

const text = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback)
const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }
const millis = (raw: Raw, key = "duration"): number => {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(text(raw[key]).trim())
  return match ? Number(match[1]) * UNITS[match[2]!]! : Number(raw[`${key}_ms`]) || 0
}
const waitFor = (raw: unknown): WaitFor => {
  const map = isRaw(raw) ? raw : {}
  if (isRaw(map.record)) return { record: { kind: String(map.record.kind ?? ""), ...(map.record.id === undefined ? {} : { id: String(map.record.id) }) } }
  if (isRaw(map.check)) return { check: { connection: String(map.check.connection ?? ""), every_ms: 60_000, when: String(map.check.when ?? "") } }
  const paths = isRaw(map.files) ? map.files.paths : undefined
  return { files: { paths: (Array.isArray(paths) ? paths : [paths ?? ""]).map(String) } }
}
const TYPES: NodeType[] = ["agent", "script", "human", "flow", "set", "wait", "http", "tool", "record", "file", "search", "chat"]
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : typeof value === "string" ? [value] : [])
const map = <T>(value: unknown): Record<string, T> => (isRaw(value) ? value : {}) as Record<string, T>

/** `q: string` is short for `q: { type: string }`. */
export const specMap = (value: unknown): Record<string, InputSpec> => Object.fromEntries(Object.entries(map<unknown>(value)).map(([name, spec]) => [name, (typeof spec === "string" ? { type: spec } : spec) as InputSpec]))

export function entries(data: Raw): Entry[] {
  const nodes = data.nodes
  const pairs: [string, unknown][] = Array.isArray(nodes) ? nodes.map((n) => [isRaw(n) ? text(n.id) : "", n]) : isRaw(nodes) ? Object.entries(nodes) : []
  const seen = new Set<string>()
  return pairs.flatMap(([id, raw]): Entry[] => {
    if (!id || seen.has(id) || !isRaw(raw)) return []
    seen.add(id)
    const defaults = isRaw(data.defaults) ? data.defaults[text(raw.type)] : undefined
    return [{ id, raw, effective: isRaw(defaults) ? { ...defaults, ...raw } : raw }]
  })
}

function flowNode({ id, effective: raw }: Entry): FlowNode {
  const type: NodeType = TYPES.includes(raw.type as NodeType) ? raw.type as NodeType : "set"
  const retry = typeof raw.retry === "number" ? raw.retry : isRaw(raw.retry) ? Number(raw.retry.max) || 0 : 0
  const each = typeof raw.for_each === "string" ? { items: raw.for_each, max_parallel: 4 } : isRaw(raw.for_each) ? { items: text(raw.for_each.items), max_parallel: Number(raw.for_each.max_parallel) || 4 } : undefined
  const ui = isRaw(raw.ui) && typeof raw.ui.x === "number" && typeof raw.ui.y === "number" ? { x: raw.ui.x, y: raw.ui.y } : undefined
  const base = { id, title: text(raw.title) || undefined, description: text(raw.description) || undefined, join: raw.join === "any" ? "any" as const : "all" as const, retry: { max: retry, delay_ms: 1000, backoff: 2 }, on_interrupt: "rerun" as const, for_each: each, ui, artifacts: list(raw.artifacts).length ? list(raw.artifacts) : undefined, idle_timeout_ms: millis(raw, "idle_timeout") || undefined }
  const worktree = text(raw.worktree_of) || undefined
  if (type === "agent") return { ...base, type, provider: text(raw.provider), model: text(raw.model) || undefined, fallback_models: list(raw.fallback_models), prompt: text(raw.prompt), skills: list(raw.skills), isolation: raw.isolation === "worktree" || isRaw(raw.worktree) ? "worktree" : "none", worktree_of: worktree, independent_of: list(isRaw(raw.independent_of) ? raw.independent_of.nodes : raw.independent_of), session: raw.session === "continue" ? "continue" : "new", env: map(raw.env), options: map(raw.options) }
  if (type === "script") return { ...base, type, run: text(raw.run) || undefined, file: text(raw.file) || undefined, args: list(raw.args), shell: text(raw.shell, "sh"), env: map(raw.env), output_as: raw.output_as === "json" ? "json" : "text", ok_codes: [0], sandbox: raw.sandbox !== false, isolation: raw.isolation === "worktree" || isRaw(raw.worktree) ? "worktree" : "none", worktree_of: worktree }
  if (type === "human") {
    const options = Array.isArray(raw.options) ? raw.options.flatMap((o) => (typeof o === "string" ? [{ id: o, label: o }] : isRaw(o) && o.id ? [{ id: String(o.id), label: text(o.label, String(o.id)) }] : [])) : [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }]
    return { ...base, type, prompt: text(raw.prompt), options, fields: specMap(raw.fields), assignee: text(raw.assignee) || undefined, except: text(raw.except) || undefined, due: text(raw.due) || undefined, remind: text(raw.remind) || undefined, on_due: text(raw.on_due) || undefined }
  }
  if (type === "chat") {
    const options = Array.isArray(raw.options) ? raw.options.flatMap((o) => (typeof o === "string" ? [{ id: o, label: o }] : isRaw(o) && o.id ? [{ id: String(o.id), label: text(o.label, String(o.id)) }] : [])) : [{ id: "done", label: "Done" }]
    return { ...base, type, provider: text(raw.provider), model: text(raw.model) || undefined, fallback_models: list(raw.fallback_models), prompt: text(raw.prompt), skills: list(raw.skills), opens: raw.opens === "person" ? "person" : "agent", max_turns: Number(raw.max_turns) || 40, options, env: map(raw.env), worktree_of: worktree }
  }
  if (type === "flow") return { ...base, type, flow: text(raw.flow), inputs: map(raw.inputs) }
  if (type === "wait" && raw.for !== undefined) return { ...base, type, for: waitFor(raw.for) }
  if (type === "wait") return raw.until === undefined ? { ...base, type, duration_ms: millis(raw) } : { ...base, type, until: String(raw.until) }
  if (type === "http") return { ...base, type, connection: text(raw.connection) || undefined, method: text(raw.method, "GET") as "GET", url: text(raw.url), query: map(raw.query), headers: map(raw.headers), body: raw.body, files: isRaw(raw.files) ? map(raw.files) : undefined, body_file: text(raw.body_file) || undefined, output_as: raw.output_as === "file" || raw.output_as === "text" ? raw.output_as : "json" }
  if (type === "tool") return { ...base, type, connection: text(raw.connection), tool: text(raw.tool), arguments: map(raw.arguments), effect: raw.effect === "read" ? "read" : "write" }
  if (type === "record") return { ...base, type, action: text(raw.action, "find") as "find", kind: text(raw.kind), fields: map(raw.fields), where: text(raw.where) || undefined }
  if (type === "search") return { ...base, type, in: typeof raw.in === "string" ? [raw.in] : list(raw.in), query: text(raw.query) }
  if (type === "file") return { ...base, type, action: text(raw.action, "read") as "read", path: text(raw.path) || undefined, glob: text(raw.glob) || undefined, to: text(raw.to) || undefined, worktree_of: worktree }
  return { ...base, type, values: map(raw.values), save: list(raw.save) }
}

export function modelOf(source: string, name: string): Model | undefined {
  const data = read(source)
  if (!data) return undefined
  const nodes = entries(data)
  const edges: FlowEdge[] = edgeList(data.edges, new Set(nodes.map((n) => n.id))).map((e) => ({ id: e.id, from: e.from, to: e.to, on: e.on, when: e.when, label: e.label, ...(e.loop === undefined ? {} : { loop: { max: e.max! } }) }))
  const def: FlowDef = { version: 1, name, title: text(data.title) || undefined, description: text(data.description) || undefined, inputs: specMap(data.inputs), concurrency: Number(data.concurrency) || 4, triggers: [], nodes: nodes.map(flowNode), edges }
  return { data, nodes, def }
}
