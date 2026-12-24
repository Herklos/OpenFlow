// What a flow keeps between runs: .flows/state/flows/<flow>.json. Only the host writes it, one write at a time.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Json } from "../../types.ts"

export const DONE_MAX = 5000

/** `done`: per node, the items a run finished, oldest first. */
export type Kept = { values: Record<string, Json>; done: Record<string, { key: string; run: string }[]> }

const file = (root: string, flow: string) => join(root, ".flows", "state", "flows", `${flow}.json`)

/** Throws on a file that cannot be read: starting from nothing would repeat work already done. */
export function readKept(root: string, flow: string): Kept {
  let text: string
  try { text = readFileSync(file(root, flow), "utf8") } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { values: {}, done: {} }
    throw error
  }
  try {
    const data = JSON.parse(text) as Partial<Kept>
    return { values: data.values ?? {}, done: data.done ?? {} }
  } catch {
    throw new Error(`.flows/state/flows/${flow}.json is not JSON: mend it, or delete it to start over`)
  }
}

function write(root: string, flow: string, kept: Kept) {
  const path = file(root, flow)
  mkdirSync(join(path, ".."), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(kept, null, 2))
  renameSync(temp, path)
}

export function saveValues(root: string, flow: string, values: Record<string, Json>) {
  const kept = readKept(root, flow)
  write(root, flow, { ...kept, values: { ...kept.values, ...values } })
}

export function markDone(root: string, flow: string, node: string, keys: string[], run: string) {
  const kept = readKept(root, flow)
  const list = Object.hasOwn(kept.done, node) ? kept.done[node]! : []
  const known = new Set(list.map((entry) => entry.key))
  const fresh = [...new Set(keys)].filter((key) => !known.has(key)).map((key) => ({ key, run }))
  if (!fresh.length) return
  write(root, flow, { ...kept, done: { ...kept.done, [node]: [...list, ...fresh].slice(-DONE_MAX) } })
}

/** The items of `node` that other runs finished. */
export function doneElsewhere(root: string, flow: string, node: string, run: string): Set<string> {
  const { done } = readKept(root, flow)
  return new Set((Object.hasOwn(done, node) ? done[node]! : []).filter((entry) => entry.run !== run).map((entry) => entry.key))
}
