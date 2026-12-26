// `records about <text>`: every place that holds a name or an address, for the person who asks.
import { join, relative } from "node:path"
import { loadKinds } from "../records/kinds.ts"
import { readLog } from "../records/log.ts"
import { listRecords } from "../records/store.ts"
import { readEvents } from "../run/read.ts"
import { runDir } from "../run/journal.ts"
import type { Json } from "../types.ts"
import { personalNames } from "./fields.ts"
import { found, foundIn, MIN_CHARS, needle, strings } from "./match.ts"
import { inFile, traceFiles, traceRuns, walk } from "./trace.ts"

const SNIPPET = 300
const SNIPPETS = 40

export type About = {
  text: string
  records: { id: string; kind: string; title: string; status: string; fields: Record<string, Json>; body: string; personal: string[]; history: unknown[] }[]
  runs: { id: string; flow: string; says: string[]; files: string[] }[]
  files: string[]
}

export function about(root: string, text: string): About {
  const one = needle("text", text)
  if (!one) throw new Error(`give at least ${MIN_CHARS} characters (or a number of 6 digits) to search for`)
  const needles = [one]
  const kinds = loadKinds(root)
  const records = listRecords(root, undefined, kinds).records.flatMap((record): About["records"] => {
    const { id, kind, title, status, fields, body } = record
    const history = readLog(root, kind, id).entries
    if (!foundIn(needles, [title, fields, body, history]).size) return []
    return [{ id, kind, title, status, fields, body, personal: personalNames(kinds.find((k) => k.name === kind)!.def!.fields), history: history.map(({ source, ...entry }) => entry) }]
  })
  const runs = traceRuns(root, needles).map(({ id, flow }) => {
    const says = new Set<string>()
    for (const event of readEvents(root, id)) {
      for (const line of strings(event.type === "run_created" ? { ...event.data, def: undefined } : event.data)) if (found(needles, line).length && says.size < SNIPPETS) says.add(line.slice(0, SNIPPET))
    }
    const dir = runDir(root, id)
    const files = walk(dir).filter((path) => relative(dir, path) !== "events.ndjson" && inFile(needles, path, relative(dir, path)).size)
    return { id, flow, says: [...says], files: files.map((path) => relative(root, join(path))) }
  })
  return { text, records, runs, files: traceFiles(root, needles).map((f) => f.path) }
}
