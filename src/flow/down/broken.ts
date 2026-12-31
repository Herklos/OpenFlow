// What a stop left unreadable: state files that were set aside, and runs whose journal is damaged. Listed until a person has seen to them.
import { readdirSync, renameSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { journalPath } from "../run/journal.ts"
import { readRun, runHead, runIds } from "../run/read.ts"
import type { DamagedRun, LostState } from "../web/contract.ts"

const ASIDE = /^(.+\.json)\.broken-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/
const stateDir = (root: string) => join(root, ".flows", "state")

/** Kept under another name, so that the next save does not write over what may still be read by eye. */
export function setAside(file: string, now = new Date()): void {
  try { renameSync(file, `${file}.broken-${now.toISOString().replace(/[-:]|\.\d+/g, "")}`) } catch { /* another process did */ }
}

const MEANS: Record<string, string> = {
  "triggers.json": "schedules count from the restart: a start that was due may be missing",
  "watch.json": "changes to files, branches and runs from before the restart may have started nothing",
  "record-triggers.json": "changes to records from before the restart may have started nothing",
  "occurrences.json": "dates that came due before the restart may have started nothing",
  "polls.json": "what a service had before the restart is taken as seen",
  "hooks.json": "a webhook call that is sent again may start a second run",
  "suspended.json": "a provider that was stopped after errors is used again",
  "notify.json": "a message from before the restart may not have been sent",
}

export function lostStates(root: string): LostState[] {
  let names: string[]
  try { names = readdirSync(stateDir(root)) } catch { return [] }
  return names.flatMap((name) => {
    const [, file, y, m, d, h, min, s] = ASIDE.exec(name) ?? []
    return file ? [{ file, at: `${y}-${m}-${d}T${h}:${min}:${s}Z`, means: MEANS[file] ?? "what it held is forgotten" }] : []
  }).sort((a, b) => b.at.localeCompare(a.at))
}

/** A person has seen that this file was lost: how many copies went. */
export function leaveLost(root: string, file: string): number {
  let names: string[]
  try { names = readdirSync(stateDir(root)).filter((name) => ASIDE.exec(name)?.[1] === file) } catch { return 0 }
  for (const name of names) rmSync(join(stateDir(root), name), { force: true })
  return names.length
}

const damaged = new Map<string, { key: string; found: DamagedRun }>()

/** `readRun` keeps what it read, so a whole journal costs one look at the file. */
export function damagedRuns(root: string): DamagedRun[] {
  return runIds(root).flatMap((run) => {
    const path = journalPath(root, run)
    let key = ""
    try {
      const { size, mtimeMs } = statSync(path)
      key = `${size}:${mtimeMs}`
      const known = damaged.get(path)
      if (known?.key === key) return [known.found]
      readRun(root, run)
      damaged.delete(path)
      return []
    } catch (error) {
      if (!key) return []
      const head = runHead(root, run)
      const found = { run, ...(typeof head?.flow === "string" ? { flow: head.flow } : {}), why: (error as Error).message }
      damaged.set(path, { key, found })
      return [found]
    }
  })
}
