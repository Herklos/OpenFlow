// POST /api/flow/rules: the list of .flows/rules.yaml as the page has it, comments kept. A rule that reaches outside
// with no person asked is only written by hand.
import { join } from "node:path"
import { isMap, isSeq, parseDocument, YAMLSeq, type Document, type YAMLMap } from "yaml"
import { loadConfig, loadFlows } from "../def/index.ts"
import { equal, isObject } from "../def/expr-eval.ts"
import type { Json } from "../types.ts"
import { HttpError, ok, type Reply } from "../web/http.ts"
import { current, digest, replace } from "../web/writes.ts"
import { ruleProblems, ruleWrites } from "./check.ts"
import { parseRules } from "./load.ts"
import { rulesPayload } from "./web.ts"

const KEYS = ["name", "flow", "node", "when", "choose", "max_per_day", "allow_writes"]
const SHAPE = "Send {base, rules: [{at?, name?, flow, node, when?, choose, max_per_day?}]}, as GET /api/flow/rules gives them."
const bad = () => new HttpError(400, "invalid_body", SHAPE)
const pathOf = (root: string) => join(root, ".flows", "rules.yaml")

export function rulesBase(root: string): string {
  const source = current(root, pathOf(root), "")
  return source === undefined ? "" : digest(source)
}

type Wanted = { at?: number; values: Record<string, Json> }

function wanted(list: unknown): Wanted[] {
  if (!Array.isArray(list) || list.length > 500) throw bad()
  return list.map((item) => {
    if (!isObject(item)) throw bad()
    // `today` and a computed name come back with what GET gave.
    const { at, today, ...values } = item
    if (at !== undefined && !Number.isSafeInteger(at)) throw bad()
    if (Object.keys(values).some((key) => !KEYS.includes(key))) throw bad()
    if (values.allow_writes === false) delete values.allow_writes
    // A name GET made up from the flow and node is not written.
    if (typeof values.name === "string" && (values.name === `${values.flow}/${values.node}` || values.name.startsWith(`${values.flow}/${values.node}#`))) delete values.name
    return { ...(at === undefined ? {} : { at: at as number }), values: values as Record<string, Json> }
  })
}

function change(map: YAMLMap, doc: Document, values: Record<string, Json>) {
  for (const key of KEYS) {
    if (values[key] === undefined || values[key] === "") map.delete(key)
    else if (!equal((map.get(key) ?? null) as Json, values[key]!)) map.set(map.has(key) ? key : doc.createNode(key), doc.createNode(values[key]))
  }
}

export function saveRules(root: string, body: Record<string, unknown>): Reply {
  const { base, rules, ...rest } = body
  if (typeof base !== "string" || Object.keys(rest).length) throw bad()
  const list = wanted(rules)
  const path = pathOf(root)
  const source = current(root, path, "")
  if ((source === undefined ? "" : digest(source)) !== base) throw new HttpError(409, "rules_changed", ".flows/rules.yaml changed since you loaded it.", { next: "Load the new version, then save again." })
  const doc = parseDocument(source ?? "")
  if (doc.errors.length || (doc.contents !== null && !isSeq(doc.contents))) throw new HttpError(422, "invalid_rules", ".flows/rules.yaml is not a list of rules. Fix it by hand first.")
  const before = isSeq(doc.contents) ? doc.contents.items : []
  const used = new Set<number>()
  const flows = loadFlows(root, loadConfig(root).config)
  const items = list.map(({ at, values }) => {
    const old = at !== undefined && !used.has(at) ? before[at] : undefined
    if (at !== undefined) used.add(at)
    const had = isMap(old) ? (old.toJSON() as Record<string, Json>) : undefined
    const same = !!had && KEYS.every((key) => equal(had[key] ?? (key === "allow_writes" ? false : null), values[key] ?? (key === "allow_writes" ? false : null)))
    if (!same) {
      const writes = ruleWrites(root, flows, values as { flow: string; node: string; choose: string })
      if (values.allow_writes || writes) {
        throw new HttpError(422, "needs_allow_writes", `The rule for ${String(values.flow)}/${String(values.node)} would act with no person asked${writes ? `: "${String(values.choose)}" ${writes}` : ""}. Write it in .flows/rules.yaml by hand, with allow_writes: true.`)
      }
    }
    if (!isMap(old)) return doc.createNode(values, { flow: true })
    if (!same) change(old, doc, values)
    return old
  })
  const seq = isSeq(doc.contents) ? doc.contents : new YAMLSeq()
  seq.items = items
  if (!items.length) seq.flow = true
  else if (!before.length) seq.flow = false
  doc.contents = seq as never
  const next = doc.toString({ lineWidth: 0, flowCollectionPadding: true })
  const errors = (text: string) => ruleProblems(root, flows, parseRules(text)).filter((p) => p.severity === "error").map((p) => `${p.path}: ${p.message}`)
  const old = errors(source ?? "")
  const added = errors(next).filter((e) => !old.includes(e))
  if (added.length) throw new HttpError(422, "invalid_rules", `Not saved, the rules would not load: ${added.join("; ")}`)
  if (next !== (source ?? "")) replace(path, "rules", next)
  return ok(rulesPayload(root))
}
