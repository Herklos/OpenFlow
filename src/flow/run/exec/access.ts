// `access: read`: what git sees of a checkout, before and after. Ignored files are not looked at.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync, readlinkSync } from "node:fs"
import { join } from "node:path"
import { gitBin, gitEnv } from "../../../root.ts"

export type Snapshot = { head: string; files: Map<string, string> }

/** The engine's own files, which it writes while the node runs; records too, written by other nodes and by people. */
const RUNTIME = /(^|\/)\.flows\/(runs\/|inbox\/|records\/|state\/|\.lock)/

function git(cwd: string, args: string[]) {
  return spawnSync(gitBin(), ["--no-optional-locks", ...args], { cwd, encoding: "utf8", env: gitEnv(), timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })
}

function content(path: string): string {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return `link ${readlinkSync(path)}`
    return stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "dir"
  } catch { return "gone" }
}

/** Throws outside a git repository. */
export function snapshot(cwd: string): Snapshot {
  const top = git(cwd, ["rev-parse", "--show-toplevel"])
  if (top.status !== 0) throw new Error(`access: read needs a git repository, and ${cwd} is not in one`)
  const status = git(cwd, ["status", "--porcelain=v1", "-z", "-uall"])
  if (status.status !== 0) throw new Error(`access: read cannot read the tree: ${(status.stderr || status.error?.message || "").trim().slice(0, 300)}`)
  const head = `${git(cwd, ["symbolic-ref", "--quiet", "HEAD"]).stdout.trim()} ${git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"]).stdout.trim()}`
  const files = new Map<string, string>()
  const fields = status.stdout.split("\0")
  for (let i = 0; i < fields.length; i++) {
    const code = fields[i]!.slice(0, 2)
    const path = fields[i]!.slice(3)
    if (!path) continue
    // A rename or copy is followed by the path it came from.
    const from = /[RC]/.test(code) ? fields[++i] : undefined
    if (!RUNTIME.test(path)) files.set(path, `${code} ${from ?? ""} ${content(join(top.stdout.trim(), path))}`)
  }
  return { head, files }
}

/** The paths that differ, and HEAD when it moved. */
export function changes(before: Snapshot, after: Snapshot): string[] {
  const paths = new Set([...before.files.keys(), ...after.files.keys()])
  const changed = [...paths].filter((p) => before.files.get(p) !== after.files.get(p)).sort()
  return before.head === after.head ? changed : ["HEAD", ...changed]
}
