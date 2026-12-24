// One evaluation at a time per project, and how far it is: .flows/state/evals/. The terminal and the host share it.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { acquireLock, LockHeld, readLock } from "../../lock.ts"
import { readResult, saveResult } from "./results.ts"
import type { EvalProgress } from "./types.ts"

export const progressDir = (root: string) => join(root, ".flows", "state", "evals")
export const INTERRUPTED = "interrupted: the process that ran it ended. It is not continued; start it again if you want the rest"

type Stored = EvalProgress & { claim: string; result?: string }

export class EvalBusy extends Error {
  constructor(running: string | undefined) {
    super(`${running === undefined ? "an evaluation" : `the evaluation "${running}"`} is already running in this project: wait for it, or stop it`)
  }
}

function write(root: string, row: Stored) {
  const file = join(progressDir(root), `${row.name}.json`)
  writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify(row))
  renameSync(`${file}.${process.pid}.tmp`, file)
}

function stored(root: string): Stored[] {
  let files: string[]
  try { files = readdirSync(progressDir(root)).filter((f) => f.endsWith(".json")) } catch { return [] }
  return files.flatMap((f) => {
    try { return [JSON.parse(readFileSync(join(progressDir(root), f), "utf8")) as Stored] } catch { return [] }
  })
}

const held = (root: string) => { try { return readLock(progressDir(root))?.id } catch { return } }

function shown({ claim, result, ...row }: Stored, holder: string | undefined): EvalProgress {
  return row.running && claim !== holder ? { ...row, running: false, stopped: INTERRUPTED } : row
}

export function listProgress(root: string): EvalProgress[] {
  const rows = stored(root)
  const holder = rows.some((r) => r.running) ? held(root) : undefined
  return rows.map((r) => shown(r, holder))
}

export const readProgress = (root: string, name: string) => listProgress(root).find((r) => r.name === name)

export function claimEval(root: string, start: Pick<EvalProgress, "name" | "by" | "total" | "max_cost_usd">) {
  mkdirSync(progressDir(root), { recursive: true })
  let lock: ReturnType<typeof acquireLock>
  try { lock = acquireLock(progressDir(root)) } catch (e) {
    if (e instanceof LockHeld) throw new EvalBusy(listProgress(root).find((r) => r.running)?.name)
    throw e
  }
  const row: Stored = { ...start, running: true, done: 0, calls: 0, spent_usd: 0, unpriced_calls: 0, started_at: new Date().toISOString(), claim: lock.owner.id }
  write(root, row)
  return {
    update(changes: Partial<Stored>) {
      write(root, Object.assign(row, changes))
    },
    finish(stopped?: string) {
      write(root, Object.assign(row, { running: false, ended_at: new Date().toISOString(), ...(stopped ? { stopped } : {}) }))
      lock.release()
    },
  }
}

/** A starting host records what an earlier process left unfinished, in the progress and in the result so far. */
export function markInterrupted(root: string, log: (line: string) => void) {
  const holder = held(root)
  for (const row of stored(root)) {
    if (!row.running || row.claim === holder) continue
    write(root, { ...row, running: false, stopped: INTERRUPTED })
    const result = row.result ? readResult(row.result) : undefined
    if (result && !result.stopped) saveResult(root, { ...result, stopped: INTERRUPTED }, row.result!)
    log(`evaluation ${row.name}: ${INTERRUPTED}`)
  }
}
