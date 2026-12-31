// A `run` check: hidden files of a commit are put over the work, and the command is asked there,
// sandboxed as a script step is, with no network and nothing writable but the throwaway folder.
import { spawn } from "node:child_process"
import { existsSync, lstatSync, mkdtempSync, symlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { gitEnv } from "../../../root.ts"
import { mask } from "../../connect/mask.ts"
import { noteWork } from "../../providers/leftover.ts"
import { sandboxAdvice, sandboxed } from "../../run/exec/script.ts"
import type { FlowsConfig } from "../../types.ts"
import type { RunCheck } from "../types.ts"
import { filesAt, matches, putFiles } from "./tree.ts"

const TIMEOUT_MS = 10 * 60_000
const KEPT = 16_000
const SHOWN = 800

/** `code` is how the command ended. `broken`: it was not run at all, which says nothing about the work. */
export type Ran = { ok: boolean; why?: string; code?: number; broken?: boolean }
export type RunJob = {
  project: string
  config: FlowsConfig
  /** The throwaway repository; its parent folder is all that can be written. */
  root: string
  /** Where the agent worked: `root` or a worktree beside it. */
  folder: string
  check: RunCheck
  signal?: AbortSignal
}

/** The files a check takes; `from` is a commit of the project. */
export function takenFiles(project: string, check: RunCheck) {
  return check.from === undefined ? [] : filesAt(project, check.from).filter((e) => e.mode !== "120000" && matches(e.path, check.files!))
}

/** As check.sh does: a folder with none borrows the installed packages of the project. */
function lend(project: string, folder: string) {
  const to = join(folder, "node_modules")
  if (!existsSync(join(project, "node_modules"))) return
  try { lstatSync(to) } catch { symlinkSync(join(project, "node_modules"), to) }
}

export async function runCommand({ project, config, root, folder, check, signal }: RunJob): Promise<Ran> {
  const broken = (why: string): Ran => ({ ok: false, broken: true, why })
  let argv: string[] | undefined
  const env: NodeJS.ProcessEnv = gitEnv()
  try {
    putFiles(project, folder, takenFiles(project, check))
    lend(project, folder)
    const base = dirname(root)
    const tmp = mkdtempSync(join(base, "check-"))
    for (const name of Object.keys(env)) if (name.startsWith("OPENFLOW_")) delete env[name]
    Object.assign(env, { TMPDIR: tmp, XDG_CACHE_HOME: join(tmp, "cache"), npm_config_cache: join(tmp, "npm"), CI: "1" })
    argv = sandboxed(project, config, ["/bin/sh", "-c", check.run], env, ["npm_config_cache"], base)
  } catch (e) {
    return broken((e as Error).message)
  }
  if (!argv) return broken(`no usable sandbox: ${sandboxAdvice()}`)
  if (signal?.aborted) return broken("stopped before it started")
  const limit = check.timeout_ms ?? TIMEOUT_MS
  return new Promise((done) => {
    const child = spawn(argv[0]!, argv.slice(1), { cwd: folder, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
    const forget = noteWork(project, child.pid)
    let output = Buffer.alloc(0)
    let late = false
    const add = (chunk: Buffer) => { output = Buffer.concat([output, chunk]).subarray(-KEPT) }
    const kill = () => { try { if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL") } catch { /* the group is gone */ } }
    const timer = setTimeout(() => { late = true; kill() }, limit)
    let linger: NodeJS.Timeout | undefined
    signal?.addEventListener("abort", kill, { once: true })
    child.stdout.on("data", add)
    child.stderr.on("data", add)
    const end = (ran: Ran) => {
      clearTimeout(timer)
      clearTimeout(linger)
      signal?.removeEventListener("abort", kill)
      kill()
      forget()
      done(ran)
    }
    child.on("error", (e) => end(broken(e.message)))
    // A background child that keeps the pipes open would hold the check for ever.
    child.on("exit", () => { linger = setTimeout(() => { kill(); child.stdout.destroy(); child.stderr.destroy() }, 500) })
    child.on("close", (code) => {
      if (signal?.aborted) return end(broken("stopped"))
      if (code === 0 && !late) return end({ ok: true, code })
      const said = mask(output.toString("utf8")).trim().slice(-SHOWN)
      const how = late ? `it did not end within ${limit / 1000}s` : code === null ? "it was killed" : `exit code ${code}`
      end({ ok: false, why: said ? `${how}: ${said}` : how, ...(code === null || late ? {} : { code }) })
    })
  })
}
