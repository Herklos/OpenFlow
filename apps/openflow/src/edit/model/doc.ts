// The flow file as a YAML document: comments, key order and quoting stay with the nodes they belong to.
import { isMap, isScalar, isSeq, parseDocument, Scalar, YAMLMap, YAMLSeq, type Document } from "yaml"
import { keepLayout } from "./text.ts"

export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain }
export type Raw = { [key: string]: Plain }

export const isRaw = (value: unknown): value is Raw => Boolean(value) && typeof value === "object" && !Array.isArray(value)

const parse = (source: string) => parseDocument(source, { uniqueKeys: true })

export function parses(source: string): boolean {
  return !parse(source).errors.length
}

/** The file as plain data, or undefined when it is not a YAML map. */
export function read(source: string): Raw | undefined {
  const doc = parse(source)
  if (doc.errors.length) return undefined
  try {
    const value: unknown = doc.toJS({ maxAliasCount: 50 }) ?? {}
    return isRaw(value) ? value : undefined
  } catch {
    return undefined
  }
}

const output = (doc: Document, source: string) => doc.toString({ lineWidth: 0, indentSeq: !/^[A-Za-z_]+:[ \t]*(?:#.*)?\r?\n(?:[ \t]*(?:#.*)?\r?\n)*- /m.test(source) })

const same = (a: string, b: string) => JSON.stringify(read(a)) === JSON.stringify(read(b))

/** Applies `change` to the document and returns the new text. The source is returned when nothing changed. */
export function edit(source: string, change: (doc: Document) => void): string {
  const doc = parse(source)
  if (doc.errors.length) throw new Error("This file is not valid YAML, so it cannot be edited here.")
  if (!isMap(doc.contents)) doc.contents = new YAMLMap() as never
  // The library pads `[ a ]` and `{ a }` together; a file that writes `[a]` keeps its lists tight.
  const tight = (text: string) => (/\[ /.test(source) ? text : text.replace(/\[ ([^[\]\n]*) \]/g, "[$1]"))
  const normalized = tight(output(doc, source))
  change(doc)
  const written = output(doc, source)
  const modified = tight(written)
  if (modified === normalized) return source
  const kept = keepLayout(source, normalized, modified)
  return same(kept, written) ? kept : written
}

export const keyOf = (pair: { key: unknown }): string => String(isScalar(pair.key) ? pair.key.value : pair.key)

/** The map under `key`, made (in block style) when it is missing or empty. */
export function ensureMap(doc: Document, parent: YAMLMap, key: string): YAMLMap {
  const found = parent.get(key, true)
  if (isMap(found)) {
    if (!found.items.length) found.flow = false
    return found
  }
  const made = new YAMLMap()
  made.flow = false
  parent.set(doc.createNode(key), made)
  return made
}

export function ensureSeq(doc: Document, parent: YAMLMap, key: string): YAMLSeq {
  const found = parent.get(key, true)
  if (isSeq(found)) {
    if (!found.items.length) found.flow = false
    return found
  }
  const made = new YAMLSeq()
  made.flow = false
  parent.set(doc.createNode(key), made)
  return made
}

export const root = (doc: Document): YAMLMap => doc.contents as unknown as YAMLMap

export type NodeRef = { id: string; map: YAMLMap; index: number }

/** Both forms of `nodes`: a map keyed by id, or a list with `id`. */
export function nodeRefs(doc: Document): NodeRef[] {
  const nodes = root(doc).get("nodes", true)
  if (isMap(nodes)) return nodes.items.flatMap((pair, index): NodeRef[] => (isMap(pair.value) ? [{ id: keyOf(pair), map: pair.value, index }] : []))
  if (!isSeq(nodes)) return []
  return nodes.items.flatMap((item, index): NodeRef[] => {
    const id = isMap(item) ? item.get("id") : undefined
    return isMap(item) && typeof id === "string" ? [{ id, map: item, index }] : []
  })
}

export function findNode(doc: Document, id: string): NodeRef {
  const found = nodeRefs(doc).find((node) => node.id === id)
  if (!found) throw new Error(`There is no step "${id}".`)
  return found
}

/** A scalar for `value` that keeps the style of the one it replaces. */
export function scalar(value: Plain, before?: unknown): Scalar {
  const node = new Scalar(value)
  const old = isScalar(before) ? before : undefined
  if (old) {
    node.comment = old.comment
    node.commentBefore = old.commentBefore
    node.spaceBefore = old.spaceBefore
  }
  if (typeof value !== "string") return node
  const block = old?.type === Scalar.BLOCK_LITERAL || old?.type === Scalar.BLOCK_FOLDED
  if (value.includes("\n")) node.type = block ? old!.type : Scalar.BLOCK_LITERAL
  else if (old && !block) node.type = old.type
  return node
}
