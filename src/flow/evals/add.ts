// `eval add`: a real run turned into a case, with what a person corrected in it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { Document, parseDocument } from "yaml"
import { equal, isObject } from "../def/expr-eval.ts"
import { loadConfig, loadKinds } from "../def/index.ts"
import { readLog } from "../records/log.ts"
import { getRecord } from "../records/store.ts"
import { validFlows } from "../testing/index.ts"
import type { AgentNode, FlowDef, FlowNode, Json, RunState } from "../types.ts"
import { EVAL_NAME, evalDir, evalPath, parseEval } from "./file.ts"
import { EvalError } from "./plan.ts"

/** Every node a path leads from to `target`. */
function upstream(def: FlowDef, target: string): FlowNode[] {
  const found = new Set<string>()
  const queue = [target]
  while (queue.length) {
    const id = queue.pop()!
    for (const edge of def.edges) if (edge.to === id && !edge.loop && !found.has(edge.from)) queue.push((found.add(edge.from), edge.from))
  }
  return def.nodes.filter((n) => found.has(n.id))
}

/** The answers of the nodes before the evaluated one, as `nodes:` of a test case takes them. */
function stubs(def: FlowDef, run: RunState, target: string) {
  return Object.fromEntries(upstream(def, target).flatMap((node): [string, Json][] => {
    const state = run.nodes[node.id]
    if (state?.status !== "succeeded" || node.type === "set" || node.type === "wait" || node.type === "chat") return []
    const output = state.output ?? null
    if (node.type === "human") {
      const { choice, fields } = output as { choice: string; fields?: Record<string, Json> }
      return [[node.id, { choice, ...(fields && Object.keys(fields).length ? { fields } : {}) }]]
    }
    return [[node.id, { output }]]
  }))
}

const reference = (value: unknown, node: string) =>
  typeof value === "string" ? new RegExp(`^\\{\\{\\s*nodes\\.${node}\\.output\\.([A-Za-z_]\\w*)\\s*\\}\\}$`).exec(value)?.[1] : undefined

/**
 * What a person put right afterwards: a field they edited when answering a question, or a record field
 * that was written from the answer and changed since.
 */
function corrections(root: string, run: RunState, target: string, answer: Record<string, Json>): Record<string, Json> {
  const out: Record<string, Json> = {}
  const kinds = loadKinds(root)
  for (const node of run.def.nodes) {
    const state = run.nodes[node.id]
    if (state?.status !== "succeeded" || !isObject(state.output)) continue
    if (node.type === "human") {
      for (const [name, value] of Object.entries((state.output as { fields?: Record<string, Json> }).fields ?? {})) {
        const key = reference(node.fields[name]?.default, target)
        if (key && Object.hasOwn(answer, key) && !equal(value, answer[key]!)) out[key] = value
      }
    }
    if (node.type !== "record" || (node.action !== "create" && node.action !== "update")) continue
    const def = kinds.find((k) => k.name === node.kind)?.def
    const id = (state.output as { id?: string }).id
    let record
    try { record = def && id ? getRecord(root, def, id)?.record : undefined } catch { /* broken: nothing to learn from it */ }
    if (!record) continue
    const written = state.output as { title?: Json; body?: Json; fields?: Record<string, Json> }
    const templates: Record<string, unknown> = { ...node.fields, ...(node.body === undefined ? {} : { body: node.body }) }
    const log = readLog(root, node.kind, id!).entries
    for (const [name, template] of Object.entries(templates)) {
      const key = reference(template, target)
      if (!key || !Object.hasOwn(answer, key)) continue
      const own = name === "title" || name === "body"
      const now = (own ? record[name as "title" | "body"] : record.fields[name]) ?? null
      const then = (own ? written[name as "title" | "body"] : written.fields?.[name]) ?? null
      // A later step of a flow changing it is the work going on, not a correction.
      const by = log.findLast((e) => e.changes && Object.hasOwn(e.changes, name))?.by
      if (!equal(now, then) && !by?.startsWith("r-")) out[key] = now
    }
  }
  return out
}

const short = (value: Json) => value === null || typeof value === "number" || typeof value === "boolean" || (typeof value === "string" && value.length <= 80 && !value.includes("\n"))

function checksFor(node: AgentNode, answer: Json, corrected: Record<string, Json>, judge: string | undefined) {
  const equals = (key: string, value: Json) => `output.${key} == ${JSON.stringify(value)}`
  const checks: (string | { judge: string; ask: string })[] = Object.entries(corrected).filter(([, v]) => short(v)).map(([k, v]) => equals(k, v))
  for (const [key, value] of Object.entries(corrected)) {
    if (!short(value) && judge) checks.push({ judge, ask: `Is the "${key}" of the answer true to this text, without saying anything it does not: ${JSON.stringify(value)}` })
  }
  if (checks.length) return { checks, verified: true }
  // Without a correction only the choices among fixed values are worth holding to, and a person has to agree.
  const listed = Object.entries(node.output?.properties ?? {}).filter(([k, s]) => (s.enum || s.type === "boolean") && isObject(answer) && short((answer as Record<string, Json>)[k] ?? null))
  const guessed = listed.map(([k]) => equals(k, (answer as Record<string, Json>)[k] ?? null))
  return { checks: guessed.length ? guessed : [node.output ? "output != null" : "len(output.text) > 0"], verified: false }
}

export type Added = { name: string; file: string; case: string; created: boolean; corrected: string[]; verified: boolean }

export function addCase(root: string, run: RunState, nodeId: string, into?: string): Added {
  const node = run.def.nodes.find((n) => n.id === nodeId)
  const agents = run.def.nodes.filter((n) => n.type === "agent").map((n) => n.id)
  if (node?.type !== "agent") throw new EvalError(`"${nodeId}" is not an agent node of this run: ${agents.join(", ") || "it has none"}`)
  const state = run.nodes[nodeId]
  if (state?.status !== "succeeded") throw new EvalError(`"${nodeId}" did not succeed in ${run.id}, so there is no answer to keep`)
  const flows = validFlows(root)
  const def = flows.get(run.flow)
  if (!def?.nodes.some((n) => n.id === nodeId && n.type === "agent")) throw new EvalError(`the flow "${run.flow}" no longer has an agent node "${nodeId}"`)
  if (Array.isArray(state.output) && node.output?.type !== "array") throw new EvalError(`"${nodeId}" ran once for each item of a list, which a case cannot hold: add one from a run of the flow with a single item`)

  const name = into ?? `${run.flow}-${nodeId}`
  if (!EVAL_NAME.test(name)) throw new EvalError(`"${name}" is not a name for an evaluation: letters, digits, - and _`)
  const answer = state.output ?? null
  const corrected = isObject(answer) ? corrections(root, run, nodeId, answer as Record<string, Json>) : {}
  const { config } = loadConfig(root)
  const judge = config.models?.reviewer ? "reviewer" : undefined
  const { checks, verified } = checksFor(node, answer, corrected, judge)
  const before = stubs(def, run, nodeId)
  const created = !existsSync(evalPath(root, name))
  const document = created
    ? new Document({ version: 1, flow: run.flow, node: nodeId, cases: [] })
    : parseDocument(readFileSync(evalPath(root, name), "utf8"))
  const held = created ? undefined : (document.toJS() as { flow?: string; node?: string; cases?: { name?: string }[] } | null)
  if (held && (held.flow !== run.flow || (held.node !== undefined && held.node !== nodeId))) {
    throw new EvalError(`.flows/evals/${name}.yaml is about ${held.flow}${held.node ? ` / ${held.node}` : ""}, not ${run.flow} / ${nodeId}: name another with --eval`)
  }
  const taken = new Set((held?.cases ?? []).map((c) => c.name))
  let label = `from ${run.id}`
  for (let i = 2; taken.has(label); i++) label = `from ${run.id} (${i})`
  const added = {
    name: label, inputs: run.inputs, ...(Object.keys(before).length ? { nodes: before } : {}), checks,
    ...(Object.keys(corrected).length && isObject(answer) ? { expected: { ...(answer as Record<string, Json>), ...corrected } } : {}),
  }
  document.addIn(["cases"], document.createNode(added))
  if (created) document.commentBefore = ` Cases go into git with the project: take out what should not be there.`
  const text = String(document)
  const problems = parseEval(text, name, flows).problems.filter((p) => p.severity === "error")
  if (problems.length) throw new EvalError(`the case does not fit, nothing was written: ${problems.map((p) => `${p.path}: ${p.message}`).join("; ")}`)
  mkdirSync(evalDir(root), { recursive: true })
  writeFileSync(evalPath(root, name), text)
  return { name, file: `.flows/evals/${name}.yaml`, case: label, created, corrected: Object.keys(corrected), verified }
}
