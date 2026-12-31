import type { FlowNode, InputSpec, Json, RecordNode } from "../types.ts"
import { fileShape } from "../files/parse.ts"
import { at, didYouMean, type Problems } from "./check.ts"
import { isObject } from "./expr-eval.ts"
import { references } from "./expr-parse.ts"
import { segments, unsafePlaceholders } from "./template.ts"

/** What an expression may read where it is written. */
export type Allowed = { item?: boolean; edge?: boolean; record?: boolean; secret?: boolean; /** What a `wait` looks at. */ event?: "result" | "file"; /** Names of this place alone, such as `body` under `pages`. */ local?: readonly string[] }
/** `refs` collects what was read, to check it against the output schemas once every node is parsed. */
export type RefContext = { problems: Problems; inputs: Record<string, InputSpec>; nodes: Set<string>; /** Keys some set node saves. */ saved?: Set<string>; refs?: { path: string; ref: string }[] }

const NODE_FIELDS = ["output", "status", "error", "visit", "worktree", "failed", "artifacts", "messages", "proposals", "cost_usd"]

export function checkExpression(ctx: RefContext, path: string, expression: string, allowed: Allowed = {}): void {
  let found: string[]
  try {
    found = references(expression)
  } catch (error) {
    ctx.problems.error(path, (error as Error).message)
    return
  }
  for (const ref of found) {
    ctx.refs?.push({ path, ref })
    const [root = "", name, field] = ref.split(".")
    if (allowed.local?.includes(root)) continue
    if (root === "inputs") {
      if (name !== undefined && !Object.hasOwn(ctx.inputs, name)) ctx.problems.error(path, `unknown input "${name}"${didYouMean(name, Object.keys(ctx.inputs))}`)
    } else if (root === "nodes") {
      if (name === undefined) continue
      if (!ctx.nodes.has(name)) ctx.problems.error(path, `unknown node "${name}"${didYouMean(name, [...ctx.nodes])}`)
      else if (field !== undefined && !NODE_FIELDS.includes(field)) ctx.problems.error(path, `a node has no "${field}"; use ${NODE_FIELDS.join(", ")}`)
    } else if (root === "item" || root === "index") {
      if (!allowed.item) ctx.problems.error(path, `"${root}" exists only under for_each`)
    } else if (root === "output" || root === "status" || root === "error") {
      if (!allowed.edge) ctx.problems.error(path, `"${root}" exists only on an edge; use nodes.<id>.${root}`)
    } else if (root === "record") {
      if (!allowed.record) ctx.problems.error(path, `"record" exists only in the \`where\` of a record node or of a wait for a record`)
    } else if (root === "secret") {
      if (!allowed.secret) ctx.problems.error(path, "a secret is read only in the headers and env of a connection, the headers and query of an http node and the env of a script")
    } else if (root === allowed.event) {
      continue
    } else if (root === "state") {
      if (name !== undefined && ctx.saved && !ctx.saved.has(name)) ctx.problems.error(path, `no set node saves "${name}"${didYouMean(name, [...ctx.saved])}`)
    } else if (root !== "run") ctx.problems.error(path, `unknown name "${root}"`)
  }
}

export function checkTemplate(ctx: RefContext, path: string, value: Json, allowed: Allowed = {}, shell = false): void {
  if (Array.isArray(value)) return value.forEach((item, i) => checkTemplate(ctx, at(path, i), item, allowed, shell))
  if (isObject(value)) return Object.entries(value).forEach(([key, item]) => checkTemplate(ctx, at(path, key), item, allowed, shell))
  if (typeof value !== "string" || !value.includes("{{")) return
  try {
    const parts = segments(value)
    for (const part of parts) if ("expr" in part) checkExpression(ctx, path, part.expr, allowed)
    if (shell && unsafePlaceholders(value, parts).length) {
      ctx.problems.error(path, 'a {{ }} inside quotes, a comment, a heredoc or after "$" or "\\" cannot be quoted safely; write it bare, the value is quoted for you')
    }
  } catch (error) {
    ctx.problems.error(path, (error as Error).message)
  }
}

/** An output schema where a missing `type` means anything. */
type Shape = { type?: string; properties?: Record<string, Shape>; required?: string[]; items?: Shape }

const fields = (names: string[]): Record<string, Shape> => Object.fromEntries(names.map((name) => [name, {}]))

function recordShape(action: RecordNode["action"]): Shape {
  if (action === "merge" || action === "ignore") return { type: "object", properties: fields(["keep", "gone", action === "merge" ? "merged" : "ignored", "left"]) }
  if (action === "duplicates") return { type: "array", items: { type: "object", properties: fields(["keep", "gone", "same"]) } }
  if (action === "delete") return { type: "object", properties: fields(["id", "deleted"]) }
  const record: Shape = { type: "object", properties: fields(["id", "kind", "title", "status", "fields", "body", "created_at", "updated_at", "updated_by", "hash"]) }
  return action === "find" ? { type: "array", items: record } : record
}

/** What a node is known to output. */
function shapeOf(node: FlowNode): Shape {
  let shape: Shape = {}
  if (node.type === "agent") shape = node.output ?? { type: "object", properties: fields(["text"]) }
  else if (node.type === "script") shape = node.output ?? (node.output_as === "text" ? { type: "object", properties: fields(["stdout", "stderr", "exit_code"]) } : {})
  else if (node.type === "set") shape = { type: "object", properties: fields(Object.keys(node.values)) }
  else if (node.type === "human") {
    shape = { type: "object", properties: { ...fields(["choice", "note", "by"]), fields: { type: "object", properties: fields(Object.keys(node.fields)) } } }
  }
  else if (node.type === "file") shape = fileShape(node)
  else if (node.type === "chat") shape = { type: "object", properties: { ...node.output?.properties, ...fields(["choice", "turns"]) } }
  else if (node.type === "record") shape = recordShape(node.action)
  else if (node.type === "search") shape = { type: "array", items: { type: "object", properties: fields(["address", "source", "title", "text", "score"]) } }
  else if (node.type === "http") shape = { type: "object", properties: { ...fields(["status", "headers", ...(node.pages ? ["pages"] : [])]), body: node.output ?? {} } }
  else if (node.type === "tool") shape = node.output ?? {}
  else if (node.type === "wait" && node.for) shape = { type: "object", properties: { arrived: {}, ...("record" in node.for ? { record: recordShape("get") } : fields(["check" in node.for ? "result" : "file"])) } }
  return node.for_each ? { type: "array", items: shape } : shape
}

/** The part of `keys` that the shape cannot have, with what it has there. */
function missing(shape: Shape | undefined, keys: string[]): { at: number; has: string } | undefined {
  for (const [at, key] of keys.entries()) {
    if (!shape?.type) return
    if (shape.type === "object") {
      if (!shape.properties) return
      if (Object.hasOwn(shape.properties, key)) shape = shape.properties[key]
      else if (shape.required?.includes(key)) return
      else return { at, has: `it has ${Object.keys(shape.properties).join(", ") || "no properties"}` }
    } else if ((shape.type === "array" || shape.type === "string") && key === "length") return
    else if (shape.type === "array" && /^\d+$/.test(key)) shape = shape.items
    else if (shape.type === "string" && /^\d+$/.test(key)) return
    else return { at, has: `it is ${shape.type === "array" ? "an array" : `a ${shape.type}`}` }
  }
}

export function checkOutputPaths(ctx: RefContext, nodes: FlowNode[], edges: Json | undefined): void {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const { path, ref } of ctx.refs ?? []) {
    let [root, id, field, ...keys] = ref.split(".")
    if (root === "output") {
      // On an edge, `output` is that of its source.
      const edge = Array.isArray(edges) ? edges[Number(path.split(".")[1])] : undefined
      if (!path.startsWith("edges.") || !isObject(edge) || typeof edge.from !== "string") continue
      keys = ref.split(".").slice(1)
      id = edge.from
    } else if (root !== "nodes" || field !== "output") continue
    const node = byId.get(id!)
    const bad = node && missing(shapeOf(node), keys)
    if (bad) ctx.problems.warn(path, `the output of "${id}" has no "${keys.slice(0, bad.at + 1).join(".")}": ${bad.has}`)
  }
}
