// The index of one source, kept in .flows/state/knowledge/ and brought up to date before it is read.
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { KnowledgeSource } from "../types.ts"
import { documents } from "./sources.ts"
import { terms } from "./text.ts"

/** Raised when passages or words are cut another way: older indexes are then rebuilt. */
const VERSION = 1

/** `a` address, `h` headings, `t` text, `w` how often each term comes, `n` how many terms. */
export type Stored = { a: string; h: string; t: string; w: Record<string, number>; n: number }
type Entry = { stamp: string; hash: string; passages: Stored[] }
type Index = { version: number; of: string; docs: Record<string, Entry> }

export type Updated = { passages: Stored[]; documents: number; changed: number; removed: number; skipped: string[] }

export const indexPath = (root: string, name: string) => join(root, ".flows", "state", "knowledge", `${name}.json`)

function counted(title: string, text: string): Pick<Stored, "w" | "n"> {
  // The words of the headings count twice: they say what the passage is about.
  const all = [...terms(title), ...terms(title), ...terms(text)]
  const w: Record<string, number> = Object.create(null)
  for (const term of all) w[term] = (w[term] ?? 0) + 1
  return { w, n: all.length }
}

export function updateIndex(root: string, name: string, source: KnowledgeSource, rebuild = false): Updated {
  const path = indexPath(root, name)
  const of = JSON.stringify(source)
  let old: Index | undefined
  if (!rebuild) {
    try { old = JSON.parse(readFileSync(path, "utf8")) as Index } catch { /* none yet, or damaged: built again */ }
    if (old?.version !== VERSION || old.of !== of) old = undefined
  }
  const skipped: string[] = []
  const next: Index = { version: VERSION, of, docs: Object.create(null) }
  let changed = 0
  let touched = !old
  for (const doc of documents(root, source, skipped)) {
    const had = old && Object.hasOwn(old.docs, doc.key) ? old.docs[doc.key] : undefined
    if (had?.stamp === doc.stamp) {
      next.docs[doc.key] = had
      continue
    }
    touched = true
    const { text, cut } = doc.load()
    const hash = createHash("sha256").update(text).digest("base64")
    if (had?.hash === hash) {
      next.docs[doc.key] = { ...had, stamp: doc.stamp }
      continue
    }
    changed++
    const passages = cut().map((c) => ({ a: c.anchor ? `${doc.key}#${c.anchor}` : doc.key, h: c.title, t: c.text, ...counted(c.title, c.text) }))
    next.docs[doc.key] = { stamp: doc.stamp, hash, passages }
  }
  const removed = Object.keys(old?.docs ?? {}).filter((key) => !(key in next.docs)).length
  if (touched || removed) save(path, next)
  const entries = Object.values(next.docs)
  return { passages: entries.flatMap((e) => e.passages), documents: entries.length, changed, removed, skipped }
}

/** An index that cannot be written only costs time the next time. */
function save(path: string, index: Index) {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`
  try {
    mkdirSync(join(path, ".."), { recursive: true })
    writeFileSync(temp, JSON.stringify(index))
    renameSync(temp, path)
  } catch { /* see above */ } finally { rmSync(temp, { force: true }) }
}
