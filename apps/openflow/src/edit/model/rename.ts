// Every place a step id is written: edges, worktree and family rules, expressions and templates.
import { isMap, isScalar, isSeq, visit, YAMLMap, type Document } from "yaml"
import { nodeRefs, root } from "./doc.ts"
import { renameInExpression, renameInTemplate } from "./refs.ts"

const TEMPLATED = ["prompt", "system", "run", "args", "cwd", "stdin", "env", "inputs", "values", "url", "query", "headers", "body", "files", "body_file", "text", "arguments", "record", "fields", "assignee", "except", "due", "remind", "until", "up_to", "show", "attach", "lang", "worktree"]

type Change = (text: string) => string

function rewrite(value: unknown, change: Change): void {
  if (isScalar(value)) {
    if (typeof value.value === "string") value.value = change(value.value)
    return
  }
  if (isMap(value) || isSeq(value)) visit(value, { Scalar: (key, node) => { if (key !== "key" && typeof node.value === "string") node.value = change(node.value) } })
}

export function renameEverywhere(doc: Document, from: string, to: string): void {
  const id: Change = (text) => (text === from ? to : text)
  const template: Change = (text) => renameInTemplate(text, from, to)
  const expression: Change = (text) => renameInExpression(text, from, to)
  const either: Change = (text) => (text.includes("{{") ? template(text) : expression(text))
  const node = (map: YAMLMap) => {
    for (const key of TEMPLATED) rewrite(map.get(key, true), template)
    rewrite(map.get("worktree_of", true), id)
    const apart = map.get("independent_of", true)
    // `{ nodes, at_least }`: only the first names steps.
    rewrite(isMap(apart) ? apart.get("nodes", true) : apart, id)
    const access = map.get("access", true)
    if (isMap(access)) rewrite(access.get("files", true), template)
    // A wait for something: `{ record | check | files: { when, ... } }`.
    const awaited = map.get("for", true)
    if (isMap(awaited)) for (const { value } of awaited.items) if (isMap(value)) for (const pair of value.items) rewrite(pair.value, String(pair.key) === "when" ? expression : template)
    const each = map.get("for_each", true)
    rewrite(map.get("where", true), expression)
    if (isMap(each)) for (const key of ["items", "once", "key", "needs"]) rewrite(each.get(key, true), expression)
    else rewrite(each, expression)
  }
  for (const ref of nodeRefs(doc)) node(ref.map)
  const defaults = root(doc).get("defaults", true)
  if (isMap(defaults)) for (const pair of defaults.items) if (isMap(pair.value)) node(pair.value)
  const edges = root(doc).get("edges", true)
  if (isSeq(edges)) {
    for (const item of edges.items) {
      if (isScalar(item)) item.value = String(item.value).split("->").map((part) => (part.trim() === from ? part.replace(from, to) : part)).join("->")
      else if (isMap(item)) {
        rewrite(item.get("from", true), id)
        rewrite(item.get("to", true), id)
        rewrite(item.get("when", true), expression)
      }
    }
  }
  const outputs = root(doc).get("outputs", true)
  if (isMap(outputs)) for (const pair of outputs.items) rewrite(pair.value, either)
  const triggers = root(doc).get("triggers", true)
  if (isSeq(triggers)) for (const item of triggers.items) if (isMap(item)) rewrite(item.get("inputs", true), template)
}
