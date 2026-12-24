// Cuts a damaged journal at the last good event. The cut part is kept beside it, and the run waits for a person.
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { EventLog } from "../../events.ts"
import { acquireLock, LockHeld } from "../../lock.ts"
import { foldAll, TERMINAL } from "../run/fold.ts"
import { hydrate, Journal, journalPath } from "../run/journal.ts"

export type Repaired =
  | { cut: false }
  | { cut: true; why: string; kept: number; lines: number; types: string[]; file: string; status: string; paused: boolean }

const typeOf = (line: string): string => {
  try { return String((JSON.parse(line) as { type?: unknown }).type ?? "unreadable") } catch { return "unreadable" }
}

export function repairRun(root: string, id: string, now = new Date()): Repaired {
  let lock: ReturnType<typeof acquireLock>
  try { lock = acquireLock(join(root, ".flows")) } catch (e) {
    if (e instanceof LockHeld) throw new Error(`a host is running (pid ${e.owner?.pid}): stop it first, then repair`)
    throw e
  }
  try {
    const path = journalPath(root, id)
    const found = EventLog.verify(path)
    if (found.ok && !found.tornBytes) return { cut: false }
    const bytes = readFileSync(path)
    const good = found.ok ? found.events : found.line - 1
    if (!good) throw new Error(`the first line of ${id} is damaged, so nothing of the run can be kept: restore it from a backup, or delete .flows/runs/${id}/`)
    let end = 0
    for (let i = 0; i < good; i++) end = bytes.indexOf(10, end) + 1
    // A last good line may lack its newline.
    if (end === 0) end = bytes.length
    const rest = bytes.subarray(end)
    const file = `${path}.cut-${now.toISOString().replace(/[-:.]/g, "")}`
    writeFileSync(file, rest, { flag: "wx" })
    const temp = `${path}.${process.pid}.tmp`
    writeFileSync(temp, bytes.subarray(0, end))
    renameSync(temp, path)
    const lines = rest.toString("utf8").split("\n").filter(Boolean)

    const journal = Journal.open(path)
    try {
      const run = foldAll(journal.events.map((e) => hydrate(root, id, e)), id)!.run
      const paused = !TERMINAL.has(run.status)
      if (paused && run.status !== "paused") journal.append("run_paused", { reason: "owner", message: "the journal was repaired: check what was cut before going on" }, now.toISOString())
      return { cut: true, why: found.ok ? "the last line was not written whole" : `line ${found.line}: ${found.reason}`, kept: good, lines: lines.length, types: [...new Set(lines.map(typeOf))], file, status: run.status, paused }
    } finally {
      journal.close()
    }
  } finally {
    lock.release()
  }
}
