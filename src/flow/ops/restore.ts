// Puts a backup into a project: never under a running host, and not over runs or records unless forced.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { acquireLock, LockHeld } from "../../lock.ts"
import { readRun, runIds } from "../run/read.ts"
import { TERMINAL } from "../run/fold.ts"
import { journalOf, type Archive } from "./archive.ts"

export type Restored = { written: number; replaced: number; unfinished: string[] }

/** A link in the project would carry a write outside of it. */
function plain(root: string, path: string) {
  const parts = path.split("/")
  for (let i = 1; i <= parts.length; i++) {
    const at = join(root, ...parts.slice(0, i))
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(at) } catch { return }
    if (stat.isSymbolicLink() || (i < parts.length ? !stat.isDirectory() : !stat.isFile())) throw new Error(`nothing restored: ${parts.slice(0, i).join("/")} is in the way (a link, or a folder where a file goes)`)
  }
}

export function restore(root: string, archive: Archive, force: boolean): Restored {
  const flows = join(root, ".flows")
  const fresh = !existsSync(flows)
  mkdirSync(flows, { recursive: true })
  let lock: ReturnType<typeof acquireLock>
  try { lock = acquireLock(flows) } catch (e) {
    if (e instanceof LockHeld) throw new Error(`nothing restored: a host is running (pid ${e.owner?.pid}): stop it first`)
    throw e
  }
  try {
    const runs = runIds(root).length
    const records = archive.entries.filter((e) => e.path.startsWith(".flows/records/") && existsSync(join(root, e.path)) && !readFileSync(join(root, e.path)).equals(e.data)).length
    if (!force && (runs || records)) {
      const what = [runs ? `${runs} run${runs === 1 ? "" : "s"}` : "", records ? `${records} record${records === 1 ? "" : "s"} that differ from the backup` : ""].filter(Boolean).join(" and ")
      throw new Error(`nothing restored: this project has ${what}. --force writes the backup over it (files that are not in the backup stay)`)
    }
    for (const entry of archive.entries) plain(root, entry.path)
    let replaced = 0
    for (const entry of archive.entries) {
      const path = join(root, entry.path)
      if (existsSync(path) && !readFileSync(path).equals(entry.data)) replaced++
      mkdirSync(dirname(path), { recursive: true })
      const temp = `${path}.${process.pid}.tmp`
      writeFileSync(temp, entry.data, { flag: "wx" })
      chmodSync(temp, entry.mode || 0o644)
      renameSync(temp, path)
    }
    const unfinished = archive.entries.flatMap((e) => journalOf(e.path) ?? []).filter((id) => {
      try { return !TERMINAL.has(readRun(root, id)!.status) } catch { return false }
    })
    return { written: archive.entries.length, replaced, unfinished }
  } finally {
    lock.release()
    // Nothing was put there: leave no trace.
    if (fresh) try { rmdirSync(flows) } catch { /* not empty */ }
  }
}
