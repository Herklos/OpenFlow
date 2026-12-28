// Adding, connecting, renaming and deleting steps. Every operation takes the file text and returns the new text.
import { isMap, isScalar, isSeq, Pair, YAMLMap, type Document } from "yaml"
import { newFlowSource } from "../../model/new-flow.ts"
import { edit, ensureMap, findNode, isRaw, keyOf, nodeRefs, read, root, scalar, type Raw } from "./doc.ts"
import { dataOf, docEdges, edgesOf, isolate, makeEdge, pushEdge, reachable, replaceEdge, type EdgeData, type EdgeEntry } from "./edges.ts"
import { kindOf } from "./kinds.ts"
import { renameEverywhere } from "./rename.ts"
import type { NodeType } from "../../../../../src/flow/types.ts"

export const ID = /^[a-z][a-z0-9_-]*$/
export type Added = { source: string; id: string }

const idsOf = (doc: Document) => new Set(nodeRefs(doc).map((node) => node.id))

export function freeId(taken: Set<string>, base: string): string {
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

function insertNode(doc: Document, type: NodeType, after?: string): string {
  const kind = kindOf(type)!
  const id = freeId(idsOf(doc), kind.id)
  const nodes = root(doc).get("nodes", true)
  const index = after === undefined ? -1 : nodeRefs(doc).find((node) => node.id === after)?.index ?? -1
  if (isSeq(nodes)) {
    nodes.flow = false
    const map = doc.createNode({ id, ...kind.content() })
    nodes.items.splice(index < 0 ? nodes.items.length : index + 1, 0, map as never)
    return id
  }
  const map = ensureMap(doc, root(doc), "nodes")
  map.items.splice(index < 0 ? map.items.length : index + 1, 0, new Pair(doc.createNode(id), doc.createNode(kind.content())) as never)
  return id
}

export function addNode(source: string, type: NodeType): Added {
  let id = ""
  const next = edit(source, (doc) => { id = insertNode(doc, type) })
  return { source: next, id }
}

export function addAfter(source: string, after: string, type: NodeType): Added {
  let id = ""
  const next = edit(source, (doc) => {
    // Written after the steps that already follow, so it is drawn below them and none of them moves.
    const next = new Set(docEdges(doc).filter((edge) => edge.from === after && edge.on === "success" && edge.loop === undefined).map((edge) => edge.to))
    const last = nodeRefs(doc).filter((node) => node.id === after || next.has(node.id)).sort((a, b) => a.index - b.index).at(-1)
    id = insertNode(doc, type, last?.id ?? after)
    pushEdge(doc, { from: after, to: id })
  })
  return { source: next, id }
}

/** Puts a new step in the middle of an edge. The first half keeps the condition, the second half the loop. */
export function insertOnEdge(source: string, edgeId: string, type: NodeType): Added {
  let id = ""
  const next = edit(source, (doc) => {
    const entry = docEdges(doc).find((edge) => edge.id === edgeId)
    if (!entry) throw new Error(`There is no edge ${edgeId}.`)
    id = insertNode(doc, type, entry.from)
    const list = root(doc).get("edges", true)
    const written = isSeq(list) ? list.items[entry.item] : undefined
    if (isScalar(written)) {
      const chain = String(written.value).split("->").map((part) => part.trim())
      chain.splice(entry.link + 1, 0, id)
      written.value = chain.join(" -> ")
      return
    }
    // The written map is kept and re-aimed, so keys the editor does not know stay; the loop moves on as written.
    if (isMap(written) && isSeq(list)) {
      const loop = written.get("loop", true)
      written.delete("loop")
      written.set("to", scalar(id, written.get("to", true)))
      const second = makeEdge(doc, { from: id, to: entry.to, ...(entry.loop === undefined ? {} : { loop: entry.loop }) })
      if (isMap(second) && loop) second.set("loop", loop)
      if (written.items.every((pair) => ["from", "to"].includes(keyOf(pair)))) {
        const first = makeEdge(doc, { from: entry.from, to: id }) as { comment?: string; commentBefore?: string; spaceBefore?: boolean }
        first.comment = written.comment ?? undefined
        first.commentBefore = written.commentBefore ?? undefined
        first.spaceBefore = written.spaceBefore
        list.items[entry.item] = first as never
      }
      list.items.splice(entry.item + 1, 0, second as never)
    }
  })
  return { source: next, id }
}

/** Whether the flow holds nothing but the step a new flow is created with, as it was written. */
export function isPlaceholder(source: string): boolean {
  const data = read(source)
  const nodes = data?.nodes
  if (!nodes || !isRaw(nodes) || Object.keys(nodes).join() !== "start" || (Array.isArray(data.edges) && data.edges.length)) return false
  return JSON.stringify(nodes.start) === JSON.stringify((read(newFlowSource(""))!.nodes as Raw).start)
}

export type Where = { after: string } | { edge: string } | null

/** A step on an edge, after a step, or on its own. The first real step takes the placeholder's place. */
export function addStep(source: string, where: Where, type: NodeType): Added {
  if (where && "edge" in where) return insertOnEdge(source, where.edge, type)
  if (isPlaceholder(source)) return addNode(deleteNode(source, "start", false), type)
  return where ? addAfter(source, where.after, type) : addNode(source, type)
}

/** A forward edge, or a loop with a limit when it would close a cycle. */
export function connect(source: string, from: string, to: string): { source: string; edge: string; loop: boolean } {
  const edges = edgesOf(source)
  const loop = reachable(edges, to).has(from)
  const plain = edges.find((edge) => edge.from === from && edge.to === to && edge.on === "success" && !edge.when && (edge.loop !== undefined) === loop)
  if (plain) return { source, edge: plain.id, loop }
  const next = edit(source, (doc) => pushEdge(doc, { from, to, ...(loop ? { loop: { max: 3 } } : {}) }))
  const count = edges.filter((edge) => edge.from === from && edge.to === to).length
  return { source: next, edge: count ? `${from}->${to}#${count + 1}` : `${from}->${to}`, loop }
}

export function renameError(source: string, from: string, to: string): string {
  if (!ID.test(to)) return "Use lower-case letters, digits, - and _, starting with a letter."
  const data = read(source)
  const nodes = data?.nodes
  const ids = Array.isArray(nodes) ? nodes.map((node) => (node as { id?: unknown }).id) : Object.keys(nodes ?? {})
  return to !== from && ids.includes(to) ? `Another step is already called ${to}.` : ""
}

export function renameNode(source: string, from: string, to: string): string {
  if (from === to) return source
  const problem = renameError(source, from, to)
  if (problem) throw new Error(problem)
  return edit(source, (doc) => {
    const node = findNode(doc, from)
    const nodes = root(doc).get("nodes", true)
    if (isMap(nodes)) {
      const pair = nodes.items[node.index]!
      pair.key = scalar(to, pair.key) as never
    }
    if (node.map.has("id")) node.map.set("id", scalar(to, node.map.get("id", true)))
    renameEverywhere(doc, from, to)
  })
}

/** Whether deleting `id` leaves a gap that can be closed: something before it and something after it. */
export function canJoin(source: string, id: string): boolean {
  const edges = edgesOf(source).filter((edge) => edge.loop === undefined)
  return edges.some((edge) => edge.to === id && edge.from !== id) && edges.some((edge) => edge.from === id && edge.to !== id)
}

/** Takes `id` out of the middle of written chains, so `a -> id -> b` becomes `a -> b`. */
function shortenChains(doc: Document, id: string, joined: Set<string>): void {
  const list = root(doc).get("edges", true)
  if (!isSeq(list)) return
  for (const item of list.items) {
    if (!isScalar(item)) continue
    const chain = String(item.value).split("->").map((part) => part.trim())
    const at = chain.indexOf(id)
    if (at <= 0 || at >= chain.length - 1 || chain.indexOf(id, at + 1) >= 0) continue
    joined.add(`${chain[at - 1]} ${chain[at + 1]}`)
    chain.splice(at, 1)
    item.value = chain.join(" -> ")
  }
}

export function deleteNode(source: string, id: string, join: boolean): string {
  return edit(source, (doc) => {
    const before = docEdges(doc).filter((edge) => edge.loop === undefined)
    const into = before.filter((edge) => edge.to === id && edge.from !== id)
    const after = before.filter((edge) => edge.from === id && edge.to !== id)
    const joined = new Set<string>()
    if (join) shortenChains(doc, id, joined)
    // Edges that close the gap take the condition of the edge that led into the step.
    const made: EdgeData[] = []
    if (join) {
      for (const first of into) {
        for (const second of after) {
          const key = `${first.from} ${second.to}`
          if (joined.has(key) || before.some((edge) => edge.from === first.from && edge.to === second.to)) continue
          joined.add(key)
          // Everything said on the way in, keys the editor does not know included, still holds.
          const { loop: _loop, ...rest } = dataOf(first)
          made.push({ ...rest, to: second.to })
        }
      }
    }
    let at: number | undefined
    for (;;) {
      const entry: EdgeEntry | undefined = docEdges(doc).find((edge) => edge.from === id || edge.to === id)
      if (!entry) break
      const position = isolate(doc, entry)
      at ??= position
      replaceEdge(doc, { ...entry, item: position, link: 0 })
    }
    if (made.length) {
      const list = root(doc).get("edges", true)
      if (isSeq(list)) list.items.splice(at ?? list.items.length, 0, ...made.map((data) => makeEdge(doc, data) as never))
      else for (const data of made) pushEdge(doc, data)
    }
    const node = findNode(doc, id)
    const nodes = root(doc).get("nodes", true)
    if (isMap(nodes) || isSeq(nodes)) nodes.items.splice(node.index, 1)
    for (const other of nodeRefs(doc)) forget(other.map, id)
    const defaults = root(doc).get("defaults", true)
    if (isMap(defaults)) for (const pair of defaults.items) if (isMap(pair.value)) forget(pair.value, id)
  })
}

function forget(map: YAMLMap, id: string): void {
  if (map.get("worktree_of") === id) map.delete("worktree_of")
  const apart = map.get("independent_of", true)
  // `{ nodes, at_least }` goes as a whole once it names nobody.
  const independent = isMap(apart) ? apart.get("nodes", true) : apart
  if (isScalar(independent) && independent.value === id) map.delete("independent_of")
  if (isSeq(independent)) {
    independent.items = independent.items.filter((item) => (isScalar(item) ? item.value : item) !== id)
    if (!independent.items.length) map.delete("independent_of")
  }
}
