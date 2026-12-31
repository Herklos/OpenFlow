// The files of a commit of the project, and the folder a case starts from: they are written out
// one by one into a repository of its own, so that no history and no later object can be reached from it.
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, matchesGlob, sep } from "node:path"
import { gitBin, gitEnv } from "../../../root.ts"
import { freshRepo, leftOut, type Space } from "../../testing/scratch.ts"

/** Where a case starts: `at` is the full name of a commit. */
export type Start = { at?: string; hide?: string[] }
export type Entry = { mode: string; object: string; path: string }

/** opencode settings are the current ones, as `.flows/` is: a case tries today's set-up on old files. */
const SETTINGS = ["opencode.json", "opencode.jsonc", ".opencode"]

export function git(cwd: string, args: string[], input?: string): Buffer {
  const done = spawnSync(gitBin(), args, { cwd, input, env: gitEnv(), timeout: 60_000, maxBuffer: 1024 * 1024 * 1024 })
  if (done.status !== 0) throw new Error(`git ${args[0]} failed: ${done.stderr?.toString().trim() || done.error?.message}`)
  return done.stdout
}

/** The full name of a commit. A ref is never read as an option. */
export function resolveCommit(project: string, ref: string): string {
  try {
    if (!ref.startsWith("-")) return git(project, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]).toString().trim()
  } catch { /* said below */ }
  throw new Error(`there is no commit "${ref}" in this project: fetch it first, or write another`)
}

export const matches = (path: string, globs: string[]) => {
  const parts = path.split("/")
  // A glob that names a folder names what is in it.
  return globs.some((glob) => parts.some((_, i) => matchesGlob(parts.slice(0, i + 1).join("/"), glob.replace(/^(\.\/)+/, ""))))
}

const safe = (path: string) => path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git")
/** Never taken from a commit: the flows and settings are the current ones. */
const own = (path: string) => [".flows", ...SETTINGS].includes(path.split("/")[0]!)

/** What the commit holds under the project's folder; submodules are left out. */
export function filesAt(project: string, commit: string): Entry[] {
  return git(project, ["ls-tree", "-r", "-z", commit]).toString().split("\0").flatMap((line) => {
    const found = /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(line)
    const entry = found && { mode: found[1]!, object: found[2]!, path: found[3]! }
    return entry && safe(entry.path) && !own(entry.path) ? [entry] : []
  })
}

function blobs(project: string, entries: Entry[]): Buffer[] {
  if (!entries.length) return []
  const out = git(project, ["cat-file", "--batch"], entries.map((e) => `${e.object}\n`).join(""))
  let at = 0
  return entries.map((entry) => {
    const end = out.indexOf(10, at)
    const size = Number(out.subarray(at, end).toString().split(" ")[2])
    if (!Number.isSafeInteger(size)) throw new Error(`git has no object for ${entry.path}: a partial clone must fetch it first`)
    const data = out.subarray(end + 1, end + 1 + size)
    at = end + size + 2
    return data
  })
}

/** The folder of `path` under `root`, made of real folders only: what an agent left there as a link or a file goes. */
function room(root: string, path: string): string {
  let at = root
  for (const part of path.split("/").slice(0, -1)) {
    at = join(at, part)
    let found
    try { found = lstatSync(at) } catch { /* not there */ }
    if (found && !found.isDirectory()) rmSync(at, { force: true })
    if (!found?.isDirectory()) mkdirSync(at)
  }
  return join(root, path)
}

/** Writes regular files of a commit over what is there. A link is never followed, and none is written. */
export function putFiles(project: string, root: string, entries: Entry[]) {
  const files = entries.filter((e) => e.mode !== "120000")
  const data = blobs(project, files)
  files.forEach((entry, i) => {
    const to = room(root, entry.path)
    rmSync(to, { recursive: true, force: true })
    writeFileSync(to, data[i]!, { flag: "wx", mode: entry.mode === "100755" ? 0o755 : 0o644 })
  })
}

/** Links of a commit, only those that stay inside the folder once all of them are there. */
function putLinks(project: string, root: string, entries: Entry[]) {
  const links = entries.filter((e) => e.mode === "120000")
  const made = blobs(project, links).map((target, i) => {
    const to = room(root, links[i]!.path)
    symlinkSync(target.toString(), to)
    return to
  })
  const inside = realpathSync(root)
  const outside = made.filter((link) => {
    try { return !realpathSync(link).startsWith(inside + sep) } catch { return true }
  })
  for (const link of outside) rmSync(link, { force: true })
}

function removeHidden(root: string, globs: string[], folder = "") {
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.name === ".git" || path === ".flows") continue
    if (matches(path, globs)) rmSync(join(root, path), { recursive: true, force: true })
    else if (entry.isDirectory()) removeHidden(root, globs, path)
  }
}

const copy = (project: string, from: string, to: string) =>
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, filter: (source) => !["node_modules", ".git"].includes(basename(source)) && !leftOut(project, source) })

/**
 * The starting folder of a case that must not look anything up: the files of `at`, or those of the project now,
 * without what `hide` names, with the current `.flows/` less its evaluations, as a repository of one commit.
 * Its worktrees go beside it, inside the same temp folder.
 */
export function startSpace(project: string, branch: string, { at, hide }: Start): Space {
  const base = mkdtempSync(join(tmpdir(), "openflow-test-"))
  const root = join(base, "repo")
  const remove = () => rmSync(base, { recursive: true, force: true })
  try {
    mkdirSync(root)
    if (at === undefined) {
      cpSync(project, root, { recursive: true, verbatimSymlinks: true, filter: (source) => basename(source) !== ".git" && !leftOut(project, source) })
    } else {
      const entries = filesAt(project, at).filter((e) => !matches(e.path, hide ?? []))
      putFiles(project, root, entries)
      putLinks(project, root, entries)
      copy(project, join(project, ".flows"), join(root, ".flows"))
      for (const name of SETTINGS) if (existsSync(join(project, name))) copy(project, join(project, name), join(root, name))
    }
    // The cases hold the commands and the names of hidden files, and what is expected.
    rmSync(join(root, ".flows", "evals"), { recursive: true, force: true })
    if (hide) removeHidden(root, hide)
    freshRepo(root, branch, true, at !== undefined)
    // Beside the folder, where Node.js and npm look for packages from it and from its worktrees, and git does not.
    if (existsSync(join(project, "node_modules"))) symlinkSync(join(project, "node_modules"), join(base, "node_modules"))
  } catch (e) {
    remove()
    throw e
  }
  return { root, remove }
}
