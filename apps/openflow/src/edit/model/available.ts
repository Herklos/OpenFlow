// What a prompt, a command or a condition may refer to at a given step or edge.
import { isRaw, type Plain } from "./doc.ts"
import type { Model } from "./graph.ts"

export type Ref = { value: string; hint: string }

const properties = (schema: Plain | undefined): [string, Plain][] => (isRaw(schema) && isRaw(schema.properties) ? Object.entries(schema.properties) : [])

/** The fields a step's output is known to have. */
function outputsOf(raw: Record<string, Plain>): string[] {
  if (raw.type === "human") return ["choice", "note", "by", ...Object.keys(isRaw(raw.fields) ? raw.fields : {}).map((f) => `fields.${f}`)]
  // What `output` checks on a web request is the body of the reply.
  if (raw.type === "http") return ["status", "headers", "body", ...properties(raw.output).map(([name]) => `body.${name}`)]
  // A search gives a list, so it has no fields of its own; a deletion is not promised anything.
  if (raw.type === "record") return raw.action === "create" || raw.action === "update" || raw.action === "get" || raw.action === "note" ? ["id", "title", "status"] : []
  if (raw.type === "chat") return ["choice", "turns", ...properties(raw.output).map(([name]) => name)]
  if (raw.type === "file" && (raw.action === "write" || raw.action === "append" || raw.action === "move" || raw.action === "copy")) return ["path"]
  if (raw.type === "search") return []
  if (isRaw(raw.output)) return properties(raw.output).map(([name]) => name)
  if (raw.type === "agent") return ["text"]
  if (raw.type === "script") return raw.output_as === "json" ? [] : ["stdout", "stderr", "exit_code"]
  if (raw.type === "set") return Object.keys(isRaw(raw.values) ? raw.values : {})
  return []
}

export function references(model: Model, node: string): Ref[] {
  const out: Ref[] = Object.keys(model.def.inputs).map((name) => ({ value: `inputs.${name}`, hint: "Input of the flow" }))
  const self = model.nodes.find((n) => n.id === node)
  if (self?.effective.for_each !== undefined) out.push({ value: "item", hint: "The current item" }, { value: "index", hint: "Its position" })
  for (const step of model.nodes) {
    if (step.effective.type !== "set" || !Array.isArray(step.effective.save)) continue
    for (const key of step.effective.save) out.push({ value: `state.${String(key)}`, hint: "Kept from the last run" })
  }
  // Steps that can run before this one, loops included, come first.
  const before = new Set([node])
  for (const id of before) for (const edge of model.def.edges) if (edge.to === id) before.add(edge.from)
  const others = model.nodes.filter((n) => n.id !== node).sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)))
  for (const other of others) {
    const fields = outputsOf(other.effective)
    if (!fields.length) out.push({ value: `nodes.${other.id}.output`, hint: `Output of ${other.id}` })
    for (const field of fields) out.push({ value: `nodes.${other.id}.output.${field}`, hint: `From ${other.id}` })
    const each = other.effective.for_each
    if (isRaw(each) && each.allow_failed === true) out.push({ value: `nodes.${other.id}.failed`, hint: `Failed items of ${other.id}` })
    if (other.effective.artifacts !== undefined) out.push({ value: `nodes.${other.id}.artifacts`, hint: `Files of ${other.id}` })
    if (other.effective.isolation === "worktree" || isRaw(other.effective.worktree)) out.push({ value: `nodes.${other.id}.worktree.branch`, hint: `Branch of ${other.id}` })
  }
  return out
}

/** Ready-made conditions for an edge leaving `from`. */
export function conditions(model: Model, from: string): string[] {
  const source = model.nodes.find((n) => n.id === from)?.effective
  if (!source) return []
  if (source.type === "human" || source.type === "chat") {
    const options = model.def.nodes.find((n) => n.id === from)
    return options?.type === "human" || options?.type === "chat" ? options.options.map((o) => `output.choice == '${o.id}'`) : []
  }
  return properties(source.output).flatMap(([name, spec]) => {
    if (!isRaw(spec)) return []
    if (Array.isArray(spec.enum)) return spec.enum.map((v) => `output.${name} == ${typeof v === "string" ? `'${v}'` : String(v)}`)
    if (spec.type === "boolean") return [`output.${name}`, `!output.${name}`]
    if (spec.type === "array") return [`len(output.${name}) > 0`]
    return []
  })
}
