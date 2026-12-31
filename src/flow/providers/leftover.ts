// A host killed outright can not stop its opencode server, and the agents in it go on working, at a cost.
// Each server leaves a note of who started it; whoever starts the next one stops those whose owner is gone.
import { execFileSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { processStart, sameProcessStart } from "../../lock.ts"

const folder = (root: string) => join(root, ".flows", "state", "serve")

const ps = (pid: number, column: string): string => {
  try { return execFileSync("ps", ["-ww", "-p", String(pid), "-o", `${column}=`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() } catch { return "" }
}

/** A killed process that nobody has waited for still answers to a signal. */
const alive = (pid: number): boolean => {
  try { process.kill(pid, 0) } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM" }
  return !ps(pid, "stat").startsWith("Z")
}

/** Process numbers are used again: only a command that names our port is ours. */
const isServer = (pid: number, port: number): boolean => ps(pid, "command").includes(`serve --hostname 127.0.0.1 --port ${port}`)

/** Returns the function that takes the note away. */
export function noteServer(root: string, pid: number | undefined, port: number): () => void {
  const path = join(folder(root), `${pid}.json`)
  try {
    if (pid === undefined) return () => {}
    mkdirSync(folder(root), { recursive: true })
    writeFileSync(path, JSON.stringify({ pid, port, owner: process.pid }))
  } catch { /* nothing is stopped later */ }
  return () => rmSync(path, { force: true })
}

const workFolder = (root: string) => join(root, ".flows", "state", "work")
type Work = { pid: number; start: string; owner: number; owner_start: string }

/** When a process started, with its number, is that process and no later one. Unknown is not known to be it. */
const isStill = (pid: number, start: string): boolean => {
  if (!alive(pid)) return false
  const now = processStart(pid)
  return now !== undefined && now !== "unknown" && sameProcessStart(now, start)
}

let mine: string | undefined

/** A script or an agent command, which would work on when the host is killed. Returns the function that takes the note away. */
export function noteWork(root: string, pid: number | undefined): () => void {
  const path = join(workFolder(root), `${pid}.json`)
  try {
    const start = pid === undefined ? undefined : processStart(pid)
    mine ??= processStart(process.pid)
    if (pid === undefined || start === undefined || mine === undefined) return () => {}
    mkdirSync(workFolder(root), { recursive: true })
    writeFileSync(path, JSON.stringify({ pid, start, owner: process.pid, owner_start: mine } satisfies Work))
  } catch { return () => {} }
  return () => rmSync(path, { force: true })
}

/** Before their steps are made again: two of one would do the work twice at the same time. */
function stopWork(root: string, log: (line: string) => void): void {
  let names: string[]
  try { names = readdirSync(workFolder(root)) } catch { return }
  for (const name of names) {
    const path = join(workFolder(root), name)
    let note: Work
    try { note = JSON.parse(readFileSync(path, "utf8")) } catch { rmSync(path, { force: true }); continue }
    if (!Number.isInteger(note.pid) || note.pid <= 1 || isStill(note.owner, note.owner_start)) continue
    if (isStill(note.pid, note.start)) {
      try { process.kill(-note.pid, "SIGKILL") } catch { /* gone meanwhile */ }
      log(`stopped a step (pid ${note.pid}) that a killed host had left at work`)
    }
    rmSync(path, { force: true })
  }
}

export function stopLeftovers(root: string, log: (line: string) => void): void {
  stopWork(root, log)
  let names: string[]
  try { names = readdirSync(folder(root)) } catch { return }
  for (const name of names) {
    const path = join(folder(root), name)
    let note: { pid: number; port: number; owner: number }
    try { note = JSON.parse(readFileSync(path, "utf8")) } catch { rmSync(path, { force: true }); continue }
    if (!Number.isInteger(note.pid) || note.pid <= 1 || alive(note.owner)) continue
    if (isServer(note.pid, note.port)) {
      try { process.kill(-note.pid, "SIGKILL") } catch { try { process.kill(note.pid, "SIGKILL") } catch { /* gone meanwhile */ } }
      log(`stopped the opencode server (pid ${note.pid}) that a killed host had left at work`)
    }
    rmSync(path, { force: true })
  }
}
