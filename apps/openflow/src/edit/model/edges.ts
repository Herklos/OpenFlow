// Edges as written (strings, chains, maps) and as the parser numbers them.
import { isMap, isScalar, isSeq, YAMLMap, type Document, type YAMLSeq } from "yaml"
import { ensureSeq, isRaw, nodeRefs, read, root, scalar, edit, type Plain } from "./doc.ts"

export type On = "success" | "failure" | "always" | "exhausted"
export type EdgeData = { from: string; to: string; on?: On; when?: string; label?: string; loop?: number | { max: number } }
/** `item` is the entry in the `edges` list; `link` the position inside a chain. */
export type EdgeEntry = EdgeData & { id: string; on: On; item: number; link: number; max?: number }

const chainOf = (text: string) => text.split("->").map((part) => part.trim())

/** Every edge between known nodes, with the ids the parser gives them. */
export function edgeList(raw: Plain | undefined, ids: Set<string>): EdgeEntry[] {
  if (!Array.isArray(raw)) return []
  const counts = new Map<string, number>()
  const out: EdgeEntry[] = []
  const add = (data: EdgeData, item: number, link: number) => {
    if (!ids.has(data.from) || !ids.has(data.to)) return
    const pair = `${data.from}->${data.to}`
    const n = (counts.get(pair) ?? 0) + 1
    counts.set(pair, n)
    const max = typeof data.loop === "number" ? data.loop : data.loop?.max
    out.push({ ...data, id: n === 1 ? pair : `${pair}#${n}`, on: data.on ?? "success", item, link, ...(data.loop === undefined ? {} : { max: max ?? 1 }) })
  }
  raw.forEach((value, item) => {
    if (typeof value === "string") {
      const chain = chainOf(value)
      for (let i = 1; i < chain.length; i++) add({ from: chain[i - 1]!, to: chain[i]! }, item, i - 1)
    } else if (isRaw(value) && typeof value.from === "string" && typeof value.to === "string") add(value as unknown as EdgeData, item, 0)
  })
  return out
}

export function edgesOf(source: string): EdgeEntry[] {
  const data = read(source)
  if (!data) return []
  const nodes = data.nodes
  const ids = Array.isArray(nodes) ? nodes.map((node) => (isRaw(node) ? String(node.id) : "")) : isRaw(nodes) ? Object.keys(nodes) : []
  return edgeList(data.edges, new Set(ids))
}

export function docEdges(doc: Document): EdgeEntry[] {
  const list = root(doc).get("edges", true)
  return edgeList(isSeq(list) ? (list.toJSON() as Plain) : undefined, new Set(nodeRefs(doc).map((node) => node.id)))
}

/** A map edge written on one line, or the string form when nothing but the ends is said. */
export function makeEdge(doc: Document, data: EdgeData): unknown {
  const { from: _from, to: _to, on: _on, when: _when, label: _label, loop: _loop, ...other } = data as EdgeData & Record<string, Plain>
  const plain = (!data.on || data.on === "success") && !data.when && !data.label && data.loop === undefined && !Object.keys(other).length
  if (plain) return doc.createNode(`${data.from} -> ${data.to}`)
  const map = new YAMLMap()
  map.flow = true
  const put = (key: string, value: unknown) => map.set(doc.createNode(key), value)
  put("from", doc.createNode(data.from))
  put("to", doc.createNode(data.to))
  if (data.on && data.on !== "success") put("on", doc.createNode(data.on))
  if (data.when) {
    const when = scalar(data.when)
    when.type = "QUOTE_DOUBLE"
    put("when", when)
  }
  if (data.label) put("label", doc.createNode(data.label))
  if (data.loop !== undefined) put("loop", doc.createNode(typeof data.loop === "number" ? { max: data.loop } : data.loop, { flow: true }))
  for (const [key, value] of Object.entries(other)) put(key, doc.createNode(value, { flow: true }))
  return map
}

export function pushEdge(doc: Document, data: EdgeData): void {
  const list = ensureSeq(doc, root(doc), "edges")
  list.items.push(makeEdge(doc, data) as never)
}

const list = (doc: Document) => root(doc).get("edges", true) as unknown as YAMLSeq

/**
 * Turns the chain that holds `entry` into separate entries, so the one link can change on its own.
 * Returns the position of that link in the list. Entries after it keep their order.
 */
export function isolate(doc: Document, entry: Pick<EdgeEntry, "item" | "link">): number {
  const items = list(doc).items as unknown[]
  const node = items[entry.item]
  if (!isScalar(node)) return entry.item
  const chain = chainOf(String(node.value))
  if (chain.length === 2) return entry.item
  const pieces = [chain.slice(0, entry.link + 1), chain.slice(entry.link, entry.link + 2), chain.slice(entry.link + 1)]
  const made = pieces.map((piece) => (piece.length > 1 ? scalar(piece.join(" -> ")) : undefined))
  const kept = made.filter((piece) => piece !== undefined)
  kept[0]!.commentBefore = node.commentBefore
  kept[0]!.spaceBefore = node.spaceBefore
  kept[kept.length - 1]!.comment = node.comment
  items.splice(entry.item, 1, ...kept)
  return entry.item + (made[0] ? 1 : 0)
}

const carry = (from: unknown, to: unknown) => {
  const a = from as { commentBefore?: string; comment?: string; spaceBefore?: boolean }
  const b = to as typeof a
  b.commentBefore = a.commentBefore
  b.comment = a.comment
  b.spaceBefore = a.spaceBefore
}

export function replaceEdge(doc: Document, entry: EdgeEntry, ...edges: EdgeData[]): void {
  const at = isolate(doc, entry)
  const items = list(doc).items as unknown[]
  const made = edges.map((data) => makeEdge(doc, data))
  if (made[0]) carry(items[at], made[0])
  else {
    // The comment above a removed edge usually heads a group: hand it to the next one.
    const gone = items[at] as { commentBefore?: string }
    const next = items[at + 1] as { commentBefore?: string } | undefined
    if (gone.commentBefore && next && !next.commentBefore) next.commentBefore = gone.commentBefore
  }
  items.splice(at, 1, ...made)
}

export const dataOf = (entry: EdgeEntry): EdgeData => {
  const { id: _id, item: _item, link: _link, max: _max, ...data } = entry
  return data
}

const findEdge = (doc: Document, id: string): EdgeEntry => {
  const found = docEdges(doc).find((edge) => edge.id === id)
  if (!found) throw new Error(`There is no edge ${id}.`)
  return found
}

export const removeEdge = (source: string, id: string): string => edit(source, (doc) => replaceEdge(doc, findEdge(doc, id)))

/** Sets one of `on`, `when`, `label` or `max` (the loop limit); an empty value clears it. */
export function setEdge(source: string, id: string, key: "on" | "when" | "label" | "max", value: string | number | undefined): string {
  return edit(source, (doc) => {
    const entry = findEdge(doc, id)
    const at = isolate(doc, entry)
    const items = list(doc).items as unknown[]
    let node = items[at]
    const empty = value === undefined || value === "" || (key === "on" && value === "success")
    if (!isMap(node)) {
      if (empty) return
      const made = makeEdge(doc, { ...dataOf(entry), [key === "max" ? "loop" : key]: value })
      carry(node, made)
      items[at] = made
      return
    }
    node = node as YAMLMap
    const map = node as YAMLMap
    if (key === "max") {
      const loop = map.get("loop", true)
      if (empty) map.delete("loop")
      else if (isMap(loop)) loop.set("max", scalar(value!, loop.get("max", true)))
      else map.set(map.has("loop") ? "loop" : doc.createNode("loop"), map.has("loop") ? scalar(value!, loop) : doc.createNode({ max: value }, { flow: true }))
    } else if (empty) map.delete(key)
    else if (map.has(key)) map.set(key, scalar(value!, map.get(key, true)))
    else {
      const made = scalar(value!)
      if (key === "when") made.type = "QUOTE_DOUBLE"
      map.set(doc.createNode(key), made)
    }
  })
}

/** Nodes reachable from `from` by forward edges, itself included. */
export function reachable(edges: EdgeEntry[], from: string): Set<string> {
  const seen = new Set([from])
  for (const id of seen) for (const edge of edges) if (edge.from === id && edge.loop === undefined) seen.add(edge.to)
  return seen
}
