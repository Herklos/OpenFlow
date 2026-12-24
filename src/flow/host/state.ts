// What the host keeps under .flows/state/, and which journals it has not looked at yet.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { journalPath } from "../run/journal.ts"
import { runIds } from "../run/read.ts"

export function stateFile<T>(root: string, name: string, empty: T): { data: T; save(): void } {
  const dir = join(root, ".flows", "state")
  const file = join(dir, name)
  let data = empty
  try { data = { ...empty, ...(JSON.parse(readFileSync(file, "utf8")) as T) } } catch { /* first start */ }
  return {
    data,
    save() {
      mkdirSync(dir, { recursive: true })
      const temp = `${file}.${process.pid}.tmp`
      writeFileSync(temp, JSON.stringify(data, null, 2))
      renameSync(temp, file)
    },
  }
}

export const hasJournal = (root: string, run: string): boolean => {
  try { return statSync(journalPath(root, run)).isFile() } catch { return false }
}

/** Hands `visit` each run whose journal changed since it last succeeded for it. One stat per run otherwise. */
export function journalScanner(root: string, log: (line: string) => void) {
  const seen = new Map<string, string>()
  return {
    forget: () => seen.clear(),
    scan(visit: (run: string) => void) {
      for (const id of runIds(root)) {
        try {
          const stat = statSync(journalPath(root, id))
          const signature = `${stat.size}:${stat.mtimeMs}`
          if (seen.get(id) === signature) continue
          visit(id)
          seen.set(id, signature)
        } catch (e) {
          log(`run ${id}: ${(e as Error).message}`)
        }
      }
    },
  }
}
