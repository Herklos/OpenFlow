// .flows/records/ignored.jsonl: pairs a person said are not the same. The line holds no value of either record, only
// their ids and the hashes of their files, so that a change to one of the two has the pair asked about again.
import { appendFileSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { RECORD_ID } from "../fields.ts"
import { idNumber, type StoredRecord } from "../store.ts"

export type IgnoredLine = { a: string; b: string; hashes: [string, string]; at: string; by: string }

const file = (root: string) => join(root, ".flows", "records", "ignored.jsonl")

export function readIgnored(root: string): IgnoredLine[] {
  let text: string
  try { text = readFileSync(file(root), "utf8") } catch { return [] }
  return text.split("\n").flatMap((line) => {
    try {
      const one = JSON.parse(line) as IgnoredLine
      return RECORD_ID.test(one.a) && RECORD_ID.test(one.b) && Array.isArray(one.hashes) ? [one] : []
    } catch { return [] }
  })
}

const ordered = (x: StoredRecord, y: StoredRecord) => (idNumber(x.id) <= idNumber(y.id) ? [x, y] : [y, x]) as [StoredRecord, StoredRecord]

export function isTwo(lines: IgnoredLine[], x: StoredRecord, y: StoredRecord): boolean {
  const [a, b] = ordered(x, y)
  return lines.some((one) => one.a === a.id && one.b === b.id && one.hashes[0] === a.hash && one.hashes[1] === b.hash)
}

/** False when it was already said. */
export function noteTwo(root: string, x: StoredRecord, y: StoredRecord, at: Date, by: string): boolean {
  if (isTwo(readIgnored(root), x, y)) return false
  const stat = lstatSync(file(root), { throwIfNoEntry: false })
  if (stat && !stat.isFile()) throw new Error(".flows/records/ignored.jsonl is a link or not a regular file: remove it or put the file there")
  const [a, b] = ordered(x, y)
  const before = stat ? readFileSync(file(root), "utf8") : ""
  // A line torn by a killed process is closed first, or this one would be lost with it.
  appendFileSync(file(root), `${before && !before.endsWith("\n") ? "\n" : ""}${JSON.stringify({ a: a.id, b: b.id, hashes: [a.hash, b.hash], at: at.toISOString(), by } satisfies IgnoredLine)}\n`)
  return true
}
