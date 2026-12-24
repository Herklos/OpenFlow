// Setting and clearing any field by its path, positions, and tidying up.
import { isMap, isScalar, isSeq, YAMLMap, type Document } from "yaml"
import { edit, findNode, keyOf, nodeRefs, root, scalar, type Plain } from "./doc.ts"

export type Target = { kind: "node"; id: string } | { kind: "flow" }
export type Path = (string | number)[]

/** A shorthand value written where a map is needed: `retry: 2`, `for_each: "<expr>"`. */
const LONG: Record<string, string> = { retry: "max", for_each: "items" }
/** Maps that mean nothing once they are empty. */
const PRUNE = new Set(["retry", "for_each", "env", "inputs", "fields", "outputs", "options", "ui", "query", "headers", "arguments", "budget"])

function build(doc: Document, value: Plain, before: unknown): unknown {
  if (value === null || typeof value !== "object") return scalar(value, before)
  const node = doc.createNode(value) as { flow?: boolean; comment?: string; commentBefore?: string; spaceBefore?: boolean }
  const old = before as typeof node | undefined
  if (isMap(before) || isSeq(before)) {
    node.flow = before.flow && JSON.stringify(value).length < 120
    node.comment = old!.comment
    node.commentBefore = old!.commentBefore
  } else if (Array.isArray(value) && value.every((item) => typeof item !== "object")) node.flow = JSON.stringify(value).length < 90
  keepStyles(node, before)
  return node
}

/** Block strings and quotes inside a rewritten collection stay as they were. */
function keepStyles(made: unknown, before: unknown): void {
  if (isMap(made) && isMap(before)) {
    for (const pair of made.items) {
      const old = before.items.find((other) => keyOf(other) === keyOf(pair))
      if (!old) continue
      if (isScalar(pair.value) && isScalar(old.value)) pair.value = scalar(pair.value.value as Plain, old.value) as never
      else {
        const [a, b] = [pair.value, old.value] as { flow?: boolean }[]
        if (a && b) a.flow = b.flow
        keepStyles(pair.value, old.value)
      }
    }
  } else if (isSeq(made) && isSeq(before)) made.items.forEach((item, i) => { const old = before.items[i]; if (isMap(item) && isMap(old)) { item.flow = old.flow; keepStyles(item, old) } })
}

const empty = (value: Plain | undefined): boolean => value === undefined || value === "" || (Array.isArray(value) && !value.length)

function assign(doc: Document, map: YAMLMap, path: Path, value: Plain | undefined, parent = ""): void {
  const [head, ...rest] = path
  const key = String(head)
  const found = map.get(key, true)
  if (!rest.length) {
    if (empty(value)) map.delete(key)
    else if (map.has(key)) map.set(key, build(doc, value!, found))
    else map.set(doc.createNode(key), build(doc, value!, undefined))
    return
  }
  let child: unknown = found
  if (!isMap(child) && !isSeq(child)) {
    if (empty(value)) return
    const made = new YAMLMap()
    made.flow = false
    // `q: string` under `inputs` or `fields` is short for `{ type: string }`.
    const long = parent === "inputs" || parent === "fields" ? "type" : LONG[key]
    if (isScalar(child) && long) made.set(doc.createNode(long), scalar(child.value as Plain, child))
    if (map.has(key)) map.set(key, made)
    else map.set(doc.createNode(key), made)
    child = made
  }
  if (isSeq(child)) {
    const [index, ...deeper] = rest
    const at = Number(index)
    if (!deeper.length) {
      if (value === undefined) child.items.splice(at, 1)
      else child.items[at] = build(doc, value, child.items[at]) as never
    } else if (isMap(child.items[at])) assign(doc, child.items[at] as YAMLMap, deeper, value, key)
    return
  }
  const inner = child as YAMLMap
  if (!inner.items.length) inner.flow = false
  assign(doc, inner, rest, value, key)
  if (empty(value) && !inner.items.length && PRUNE.has(key)) map.delete(key)
}

/** Sets `path` to `value`; `undefined`, "" and [] remove the key. */
export function setField(source: string, target: Target, path: Path, value: Plain | undefined): string {
  return edit(source, (doc) => assign(doc, target.kind === "node" ? findNode(doc, target.id).map : root(doc), path, value))
}

export function setPosition(source: string, id: string, x: number, y: number): string {
  return edit(source, (doc) => {
    const map = findNode(doc, id).map
    const before = map.get("ui", true)
    const made = doc.createNode({ x: Math.round(x), y: Math.round(y) }, { flow: true })
    if (isMap(before)) made.flow = before.flow
    map.set(map.has("ui") ? "ui" : (doc.createNode("ui") as never), made)
  })
}

/** Back to the automatic layout. */
export function tidy(source: string): string {
  return edit(source, (doc) => { for (const node of nodeRefs(doc)) node.map.delete("ui") })
}

export function renameKey(source: string, target: Target, path: Path, from: string, to: string): string {
  return edit(source, (doc) => {
    let map: unknown = target.kind === "node" ? findNode(doc, target.id).map : root(doc)
    for (const key of path) map = isMap(map) ? map.get(String(key), true) : isSeq(map) ? map.items[Number(key)] : undefined
    if (!isMap(map) || !to || map.has(to)) return
    const pair = map.items.find((item) => keyOf(item) === from)
    if (pair) pair.key = scalar(to, pair.key) as never
  })
}
