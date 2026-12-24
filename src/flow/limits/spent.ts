// Money spent outside a run (an evaluation asks models with no journal here), so that the daily caps count it.
import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Entry } from "./ledger.ts"

const file = (root: string) => join(root, ".flows", "state", "spent.jsonl")
const held = new Map<string, { sig: string; rows: (Entry & { ts: string })[] }>()

export function recordSpent(root: string, entry: Entry & { ts: string }): void {
  mkdirSync(dirname(file(root)), { recursive: true })
  appendFileSync(file(root), `${JSON.stringify(entry)}\n`)
}

export function spentSince(root: string, since: string): Entry[] {
  const path = file(root)
  let sig: string
  try { const s = statSync(path); sig = `${s.mtimeMs}:${s.size}` } catch { return [] }
  let hit = held.get(path)
  if (hit?.sig !== sig) {
    const rows = readFileSync(path, "utf8").split("\n").flatMap((line) => {
      try { return line ? [JSON.parse(line) as Entry & { ts: string }] : [] } catch { return [] }
    })
    held.set(path, (hit = { sig, rows }))
  }
  return hit.rows.filter((row) => row.ts >= since)
}
