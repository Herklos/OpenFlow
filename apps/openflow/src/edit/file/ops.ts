// Changes to a YAML file by path that the editors of domains and kinds share. Every change edits the text, so
// comments and unknown keys stay.
import { isMap, isSeq, YAMLSeq, type Document } from "yaml"
import { edit, isRaw, root, type Plain, type Raw } from "../model/doc.ts"
import { setField, type Path } from "../model/fields.ts"

export type { Path, Plain, Raw }

export function valueAt(data: Raw, path: Path): Plain | undefined {
  return path.reduce<Plain | undefined>((value, key) => (Array.isArray(value) ? value[Number(key)] : isRaw(value) ? value[key] : undefined), data)
}

export const setAt = (source: string, path: Path, value: Plain | undefined): string => setField(source, { kind: "flow" }, path, value)

function seqAt(doc: Document, path: Path, make: boolean): YAMLSeq | undefined {
  let at: unknown = root(doc)
  for (const [i, key] of path.entries()) {
    const found: unknown = isMap(at) ? at.get(String(key), true) : isSeq(at) ? at.items[Number(key)] : undefined
    if (i === path.length - 1) {
      if (isSeq(found)) {
        if (!found.items.length) found.flow = false
        return found
      }
      if (!make || !isMap(at)) return undefined
      const made = new YAMLSeq()
      made.flow = false
      at.set(doc.createNode(String(key)), made)
      return made
    }
    at = found
  }
  return undefined
}

const onSeq = (source: string, path: Path, make: boolean, change: (seq: YAMLSeq, doc: Document) => void): string =>
  edit(source, (doc) => {
    const seq = seqAt(doc, path, make)
    if (seq) change(seq, doc)
  })

export function append(source: string, path: Path, value: Plain): string {
  return onSeq(source, path, true, (seq, doc) => {
    const node = doc.createNode(value) as { flow?: boolean }
    node.flow = JSON.stringify(value).length < 90
    seq.add(node)
  })
}

export function remove(source: string, path: Path, index: number): string {
  return onSeq(source, path, false, (seq) => { seq.items.splice(index, 1) })
}

export function move(source: string, path: Path, from: number, to: number): string {
  return onSeq(source, path, false, (seq) => {
    if (from === to || from < 0 || to < 0 || from >= seq.items.length || to >= seq.items.length) return
    seq.items.splice(to, 0, ...seq.items.splice(from, 1))
  })
}
