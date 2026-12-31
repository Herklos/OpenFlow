// What the host keeps under .flows/state/, and which journals it has not looked at yet.
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { writeSafely } from "../disk/write.ts"
import { setAside } from "../down/broken.ts"
import { journalPath } from "../run/journal.ts"
import { runIds } from "../run/read.ts"

export function stateFile<T>(root: string, name: string, empty: T): { data: T; save(): void } {
  const file = join(root, ".flows", "state", name)
  let data = empty
  let text: string | undefined
  try { text = readFileSync(file, "utf8") } catch (error) {
    // Only a file that is not there is a first start.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  if (text !== undefined) try { data = { ...empty, ...(JSON.parse(text) as T) } } catch { setAside(file) }
  return {
    data,
    save() {
      writeSafely(file, JSON.stringify(data, null, 2))
    },
  }
}

export const hasJournal = (root: string, run: string): boolean => {
  try { return statSync(journalPath(root, run)).isFile() } catch { return false }
}

/** Hands `visit` each run whose journal changed since it last succeeded for it. One stat per run otherwise. */
export function journalScanner(root: string, log: (line: string) => void) {
  const seen = new Map<string, string>()
  const failed = new Map<string, string>()
  return {
    forget: () => seen.clear(),
    scan(visit: (run: string) => void) {
      for (const id of runIds(root)) {
        let signature = ""
        try {
          const stat = statSync(journalPath(root, id))
          signature = `${stat.size}:${stat.mtimeMs}`
          if (seen.get(id) === signature) continue
          visit(id)
          seen.set(id, signature)
        } catch (e) {
          // Tried again each time, said once.
          if (failed.get(id) !== signature) log(`run ${id}: ${(e as Error).message}`)
          failed.set(id, signature)
        }
      }
    },
  }
}
