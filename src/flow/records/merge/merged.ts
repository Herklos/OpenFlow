// .flows/records/merged.jsonl: which id went into which, so that the old one still leads to the record.
import { appendFileSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { RECORD_ID } from "../fields.ts"

import type { Source } from "../format.ts"

/** `source`: what made the one that went, so that the same node run again finds where it is now. */
export type MergedLine = { from: string; into: string; at: string; by: string; source?: Source }

export const mergedFile = (root: string) => join(root, ".flows", "records", "merged.jsonl")

const sameKind = (a: string, b: string) => a.slice(0, a.lastIndexOf("-")) === b.slice(0, b.lastIndexOf("-"))

export function mergedLines(root: string): MergedLine[] {
  let text: string
  try { text = readFileSync(mergedFile(root), "utf8") } catch { return [] }
  return text.split("\n").flatMap((line) => {
    try {
      const one = JSON.parse(line) as MergedLine
      // Edited by hand it could name anything, and `into` becomes a path.
      return RECORD_ID.test(one.from) && RECORD_ID.test(one.into) && sameKind(one.from, one.into) ? [one] : []
    } catch { return [] }
  })
}

/** The id itself while it has a record; else the one it was merged into, as far as that leads. */
export function followed(root: string, id: string, exists: (id: string) => boolean): string {
  if (exists(id)) return id
  const lines = mergedLines(root)
  const seen = new Set([id])
  let at = id
  while (!exists(at)) {
    const next = lines.findLast((line) => line.from === at)?.into
    if (next === undefined || seen.has(next)) break
    seen.add(next)
    at = next
  }
  return at
}

/** Every id that leads to this one. */
export function mergedInto(root: string, id: string): string[] {
  const lines = mergedLines(root)
  const out = new Set([id])
  for (let size = 0; size !== out.size; ) {
    size = out.size
    for (const { from, into } of lines) if (out.has(into)) out.add(from)
  }
  out.delete(id)
  return [...out]
}

/** Why the line cannot be written, so that a merge is refused before it changes anything. */
export function mergedUnwritable(root: string): string | undefined {
  let stat: ReturnType<typeof lstatSync>
  try { stat = lstatSync(mergedFile(root)) } catch { return }
  if (!stat.isFile()) return ".flows/records/merged.jsonl is a link or not a regular file, so nothing can be merged: remove it or put the file there"
}

export function noteMerged(root: string, line: MergedLine): void {
  if (mergedLines(root).some((one) => one.from === line.from && one.into === line.into)) return
  // A line torn by a killed process is closed first, or this one would be lost with it.
  let torn = false
  try {
    const text = readFileSync(mergedFile(root), "utf8")
    torn = text !== "" && !text.endsWith("\n")
  } catch { /* the first */ }
  appendFileSync(mergedFile(root), `${torn ? "\n" : ""}${JSON.stringify(line)}\n`)
}
