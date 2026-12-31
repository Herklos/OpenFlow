import { checkRecordSpecs } from "../records/inputs.ts"
import { createHash } from "node:crypto"
import type { Budget, FlowDef, FlowNode, FlowsConfig, InputSpec, Json, LoadedFlow } from "../types.ts"
import { duration, ID, knownKeys, type Locate, Problems, Reader, readYaml } from "./check.ts"
import { sharedArtifacts } from "./auto/shared.ts"
import { parseOneAtATime } from "./auto/queue.ts"
import { parseTriggers } from "./auto/triggers.ts"
import { withRole } from "../roles/apply.ts"
import { loadKinds } from "../records/kinds.ts"
import { parseScreens } from "./domain/screens.ts"
import { amount } from "./config.ts"
import { checkWrites } from "../connect/checks.ts"
import { checkStructure, parseEdges } from "./edges.ts"
import { isObject } from "./expr-eval.ts"
import { NODE_KEYS, NODE_TYPES, parseNode, withDefaults, type NodeContext } from "./nodes.ts"
import { checkExpression, checkOutputPaths, checkTemplate, type RefContext } from "./refs.ts"
import { inputSpecs } from "./spec.ts"

export const FLOW_KEYS = ["version", "name", "title", "description", "inputs", "concurrency", "timeout", "timeout_ms", "triggers", "screens", "budget", "one_at_a_time", "outputs", "nodes", "edges", "defaults"]

export type ParseContext = { root: string; config: FlowsConfig; flowNames?: string[] }
/** The result, plus what was understood even from a flow with errors, for checks across flows. */
export type Parsed = { flow: LoadedFlow; inputs?: Record<string, InputSpec>; nodes: FlowNode[]; locate?: Locate }

function rawNodes(problems: Problems, raw: Json | undefined): [string, Record<string, Json>][] {
  const entries: [string | undefined, Json, string][] = Array.isArray(raw)
    ? raw.map((node, i) => [isObject(node) && typeof node.id === "string" ? node.id : undefined, node, `nodes.${i}`])
    : isObject(raw) ? Object.entries(raw).map(([id, node]) => [id, node, `nodes.${id}`]) : []
  if (!entries.length) problems.error("nodes", "a flow needs at least one node")
  const seen = new Map<string, Record<string, Json>>()
  for (const [id, node, path] of entries) {
    if (!isObject(node)) problems.error(path, "must be a map")
    else if (id === undefined) problems.error(`${path}.id`, "is required")
    else if (!ID.test(id)) problems.error(path, `invalid node id "${id}": use [a-z][a-z0-9_-]*`)
    else if (seen.has(id)) problems.error(path, `duplicate node id "${id}"`)
    else {
      if (node.id !== undefined && node.id !== id) problems.error(`${path}.id`, `does not match the key "${id}"`)
      seen.set(id, node)
    }
  }
  return [...seen]
}

function nodeDefaults(problems: Problems, raw: Record<string, Json>): Record<string, Json> {
  knownKeys(problems, "defaults", raw, NODE_TYPES)
  for (const type of NODE_TYPES) {
    const value = Object.hasOwn(raw, type) ? raw[type] : undefined
    if (value === undefined) continue
    if (!isObject(value)) problems.error(`defaults.${type}`, "must be a map")
    else knownKeys(problems, `defaults.${type}`, value, NODE_KEYS[type].filter((key) => key !== "id" && key !== "type"))
  }
  return raw
}

function budget(problems: Problems, raw: Record<string, Json>): Budget {
  knownKeys(problems, "budget", raw, ["cost_usd", "tokens", "day_cost_usd", "on_over"])
  const reader = new Reader(problems, "budget", raw)
  const cost = amount(reader, "cost_usd")
  const tokens = reader.int("tokens", 1)
  const day = amount(reader, "day_cost_usd")
  const over = reader.oneOf("on_over", ["stop", "finish"] as const)
  if (raw.cost_usd === undefined && raw.tokens === undefined && raw.day_cost_usd === undefined && raw.on_over === undefined) problems.error("budget", "needs cost_usd, tokens, day_cost_usd or on_over")
  return { ...(cost === undefined ? {} : { cost_usd: cost }), ...(tokens === undefined ? {} : { tokens }), ...(day === undefined ? {} : { day_cost_usd: day }), ...(over ? { on_over: over } : {}) }
}

function build(problems: Problems, raw: Record<string, Json>, name: string, ctx: ParseContext): Omit<Parsed, "flow"> & { def: FlowDef } {
  knownKeys(problems, "", raw, FLOW_KEYS)
  const top = new Reader(problems, "", raw)
  if (top.get("version") !== 1) problems.error("version", top.get("version") === undefined ? 'add "version: 1"' : "must be 1")
  if (top.get("name") !== undefined && top.get("name") !== name) problems.error("name", `the file name is the flow name, "${name}"`)
  const inputs = inputSpecs(problems, "inputs", top.object("inputs") ?? {})
  checkRecordSpecs(problems, "inputs", inputs, ctx.root)
  const defaults = nodeDefaults(problems, top.object("defaults") ?? {})
  const entries = rawNodes(problems, top.get("nodes"))
  const keys = entries.flatMap(([, node]) => (Array.isArray(node.save) ? node.save.filter((key) => typeof key === "string") : []))
  const nodeContext: NodeContext = { problems, inputs, saved: new Set(keys), nodes: new Set(entries.map(([id]) => id)), root: ctx.root, config: ctx.config, refs: [] }
  const nodes = entries.flatMap(([id, raw]) => {
    const { node, body } = withRole(nodeContext, id, raw, defaults)
    const parsed = parseNode(nodeContext, id, withDefaults(node, defaults))
    if (parsed && body && (parsed.type === "agent" || parsed.type === "chat")) parsed.standing = body
    return parsed ?? []
  })
  const edges = parseEdges(nodeContext, top.get("edges"))
  // A node that could not be read would only add misleading graph errors.
  if (nodes.length === entries.length) {
    checkStructure(problems, nodes, edges)
    checkWrites(problems, nodes, edges)
    sharedArtifacts(problems, nodes)
  }

  for (const node of nodes) {
    if (node.type !== "flow" || !node.flow) continue
    const path = `nodes.${node.id}.flow`
    if (node.flow === name) problems.error(path, `subflow cycle: ${name} -> ${name}`)
    else if (ctx.flowNames && !ctx.flowNames.includes(node.flow)) problems.error(path, `unknown subflow "${node.flow}"`)
  }

  const def: FlowDef = { version: 1, name, inputs, concurrency: top.int("concurrency", 1) ?? 4, triggers: parseTriggers(nodeContext, top.get("triggers")), nodes, edges }
  const title = top.string("title")
  if (title !== undefined) def.title = title
  const description = top.string("description")
  if (description !== undefined) def.description = description
  const timeout = duration(top, "timeout")
  if (timeout !== undefined) def.timeout_ms = timeout
  const limit = top.object("budget")
  if (limit) def.budget = budget(problems, limit)
  const one = parseOneAtATime(nodeContext, top.get("one_at_a_time"))
  if (one) def.one_at_a_time = one
  const screens = top.get("screens")
  if (screens !== undefined) def.screens = parseScreens(problems, "screens", screens, { kind: "flow", refs: nodeContext, flowNames: ctx.flowNames, kinds: () => loadKinds(ctx.root) })
  const outputs = top.object("outputs")
  if (outputs) {
    for (const [key, value] of Object.entries(outputs)) {
      if (typeof value === "string" && !value.includes("{{")) checkExpression(nodeContext, `outputs.${key}`, value)
      else checkTemplate(nodeContext, `outputs.${key}`, value)
    }
    def.outputs = outputs
  }
  checkOutputPaths(nodeContext, nodes, top.get("edges"))
  return { def, inputs, nodes }
}

export function parseSource(source: string, name: string, ctx: ParseContext): Parsed {
  const problems = new Problems()
  const hash = createHash("sha256").update(source).digest("hex")
  const flow: LoadedFlow = { name, file: `.flows/flows/${name}.yaml`, problems: problems.list, hash }
  if (!ID.test(name)) problems.error("", `invalid flow name "${name}": use [a-z][a-z0-9_-]*`)
  try {
    const raw = readYaml(problems, source)
    if (!raw) return { flow, nodes: [] }
    const { def, inputs, nodes } = build(problems, raw, name, ctx)
    if (!problems.failed) flow.def = def
    return { flow, inputs, nodes, locate: problems.locate }
  } catch (error) {
    problems.error("", `the flow could not be read: ${(error as Error).message}`)
    return { flow, nodes: [] }
  } finally {
    problems.place()
  }
}

export const parseFlow = (source: string, name: string, ctx: ParseContext): LoadedFlow => parseSource(source, name, ctx).flow
