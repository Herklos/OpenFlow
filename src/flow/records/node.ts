// The keys of a `record` node, checked against the kinds when the flow is loaded.
import { at, didYouMean, type Reader } from "../def/check.ts"
import { checkExpression, checkTemplate } from "../def/refs.ts"
import type { NodeContext } from "../def/nodes.ts"
import type { Json, KindDef, NodeBase, RecordAction, RecordNode } from "../types.ts"
import { checkValue, isBlank } from "./fields.ts"
import { loadKinds } from "./kinds.ts"
import { limitProblem } from "./limits/limits.ts"
import { MAX_NOTE } from "./log.ts"
import { sortProblem, unknownFields } from "./query.ts"

export const RECORD_KEYS = ["action", "kind", "record", "fields", "body", "key", "text", "where", "sort", "limit", "required", "add", "with"]
export const ACTIONS: readonly RecordAction[] = ["create", "update", "get", "find", "delete", "note", "duplicates", "merge", "ignore"]
const USED: Record<RecordAction, string[]> = { create: ["fields", "body", "key", "where"], update: ["record", "fields", "body", "add"], get: ["record", "required"], find: ["where", "sort", "limit"], delete: ["record"], note: ["record", "text"], duplicates: ["limit"], merge: ["record", "with"], ignore: ["record", "with"] }

const literal = (value: Json) => !JSON.stringify(value).includes("{{")

/** Values that are written out in the file can be checked now. */
function checkGiven(ctx: NodeContext, path: string, node: RecordNode, def: KindDef) {
  const names = [...Object.keys(def.fields), "title", "status"]
  for (const [name, value] of Object.entries(node.fields)) {
    const where = at(at(path, "fields"), name)
    if (!names.includes(name)) ctx.problems.error(where, `kind "${def.name}" has no field "${name}"${didYouMean(name, names)}`)
    else if (value === null || !literal(value) || isBlank(def.fields[name], value)) continue
    else if (name === "status" && !def.statuses.some((s) => s.id === value)) ctx.problems.error(where, `not a status of ${def.name}: use ${def.statuses.map((s) => s.id).join(", ")}`)
    else if (def.fields[name]) {
      const wrong = checkValue(def.fields[name], value) ?? limitProblem(def.fields[name], value)
      if (wrong) ctx.problems.error(where, wrong)
    }
  }
  if (node.action !== "create") return
  for (const [name, spec] of Object.entries(def.fields)) {
    if (!spec.required || Object.hasOwn(node.fields, name) || (spec.type !== "link" && spec.default !== undefined)) continue
    ctx.problems.error(at(path, "fields"), `kind "${def.name}" requires the field "${name}"`)
  }
  if (!Object.hasOwn(node.fields, "title") && !Object.hasOwn(node.fields, def.title_field)) {
    ctx.problems.error(at(path, "fields"), `a new record needs a title: give ${def.title_field === "title" ? "title" : `title or ${def.title_field}`}`)
  }
}

export function parseRecordNode(ctx: NodeContext, reader: Reader, base: NodeBase, item: boolean): RecordNode {
  const { path, problems } = reader
  const action = reader.oneOf("action", ACTIONS)
  if (action === undefined && reader.get("action") === undefined) problems.error(at(path, "action"), `is required: ${ACTIONS.join(", ")}`)
  const kind = reader.string("kind")
  if (kind === undefined && reader.get("kind") === undefined) problems.error(at(path, "kind"), "is required")
  const node: RecordNode = { ...base, type: "record", action: action ?? "find", kind: kind ?? "", fields: reader.object("fields") ?? {} }
  const add = reader.object("add")
  if (add !== undefined) node.add = add
  const record = reader.string("record")
  if (record !== undefined) node.record = record
  const body = reader.string("body")
  if (body !== undefined) node.body = body
  const key = reader.string("key")
  if (key !== undefined) {
    node.key = key
    if (!Object.hasOwn(node.fields, key)) problems.error(at(path, "key"), `names a field that \`fields\` gives, such as \`title\`${didYouMean(key, Object.keys(node.fields))}`)
    else if (key === "status") problems.error(at(path, "key"), "can not be `status`: name a field that tells one record from another")
  }
  const text = reader.string("text")
  if (text !== undefined) node.text = text
  const other = reader.string("with")
  if (other !== undefined) node.with = other
  const where = reader.string("where")
  if (where !== undefined) node.where = where
  const sort = reader.string("sort")
  if (sort !== undefined) node.sort = sort
  const limit = reader.int("limit", 1)
  if (limit !== undefined) node.limit = limit
  if (reader.boolean("required")) node.required = true

  if (action) {
    for (const key of ["record", "fields", "body", "key", "text", "where", "sort", "limit", "required", "add", "with"]) {
      if (reader.get(key) !== undefined && !USED[action].includes(key)) problems.error(at(path, key), `\`${action}\` does not use "${key}"`)
    }
    if (USED[action].includes("with") && reader.get("with") === undefined) problems.error(at(path, "with"), `\`${action}\` needs \`with\`, the id of the other record`)
    if (USED[action].includes("record") && reader.get("record") === undefined) problems.error(at(path, "record"), `\`${action}\` needs \`record\`, the id of the record such as INV-1`)
    if (action === "create" && where !== undefined && key === undefined) problems.error(at(path, "where"), "`create` does not use \"where\" without `key`: it says which records with that key may be taken")
    if (action === "note") {
      if (reader.get("text") === undefined) problems.error(at(path, "text"), "`note` needs `text`, what the note says")
      else if (text !== undefined && !text.trim()) problems.error(at(path, "text"), "is empty")
      else if (text !== undefined && literal(text) && text.length > MAX_NOTE) problems.error(at(path, "text"), `a note is at most ${MAX_NOTE} characters`)
    }
  }
  for (const [key, value] of [["record", record], ["body", body], ["text", text], ["with", other], ["fields", node.fields], ["add", node.add]] as const) {
    if (value !== undefined) checkTemplate(ctx, at(path, key), value, { item })
  }
  if (where !== undefined) checkExpression(ctx, at(path, "where"), where, { item, record: true })

  if (!kind) return node
  const kinds = loadKinds(ctx.root)
  const found = kinds.find((k) => k.name === kind)
  if (!found) problems.error(at(path, "kind"), `unknown kind "${kind}"${didYouMean(kind, kinds.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
  else if (!found.def) problems.error(at(path, "kind"), `kind "${kind}" is invalid: see openflow validate`)
  else {
    checkGiven(ctx, path, node, found.def)
    for (const name of Object.keys(node.add ?? {})) {
      const where = at(at(path, "add"), name)
      if (found.def.fields[name]?.type !== "number") problems.error(where, `\`add\` takes number fields of ${kind}${found.def.fields[name] ? "" : didYouMean(name, Object.keys(found.def.fields))}`)
      else if (Object.hasOwn(node.fields, name)) problems.error(where, "is in `fields` too: give one")
    }
    const wrong = sort === undefined ? undefined : sortProblem(sort, [found.def])
    if (wrong) problems.error(at(path, "sort"), wrong)
    try {
      const unknown = where === undefined ? undefined : unknownFields(where, [found.def])
      if (unknown) problems.error(at(path, "where"), unknown)
    } catch { /* checkExpression named it */ }
  }
  return node
}
