// The throwaway project a case runs in. Nothing here writes to the user's project.
import { spawnSync } from "node:child_process"
import { appendFileSync, constants, cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, sep } from "node:path"
import { gitBin, gitEnv } from "../../root.ts"

const HOST_FILES = ["runs", "inbox", "state", ".lock", "tests", "records", "secrets.env", join("evals", "results")].map((name) => join(".flows", name))

/** A repository of its own, with one commit of what is there: no history, no remote. `force` takes ignored files too. */
export function freshRepo(root: string, branch: string, all: boolean, force = false) {
  git(root, ["init", "-q", "-b", branch])
  settle(root, "[user]\n\tname = openflow test\n\temail = test@openflow.invalid\n")
  appendFileSync(join(root, ".git", "info", "exclude"), ".flows/runs/\n")
  if (all) git(root, ["add", "-A", ...(force ? ["-f"] : [])])
  git(root, ["commit", "-q", "--allow-empty", "-m", "scratch"])
}

const settle = (root: string, user: string) => appendFileSync(join(root, ".git", "config"), `${user}[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[core]\n\thooksPath = /dev/null\n`)

/** What a copy of a project never takes: the engine's own files, secrets, and links back into the project. */
export function leftOut(project: string, source: string): boolean {
  if (HOST_FILES.includes(relative(project, source))) return true
  if (!lstatSync(source).isSymbolicLink()) return false
  const target = readlinkSync(source)
  return isAbsolute(target) && (target === project || target.startsWith(project + sep))
}

function git(cwd: string, args: string[]) {
  const done = spawnSync(gitBin(), args, { cwd, encoding: "utf8", env: gitEnv(), timeout: 60_000 })
  if (done.status !== 0) throw new Error(`git ${args[0]} in the scratch copy failed: ${done.stderr || done.error?.message}`)
}

export type Space = { root: string; remove: () => void }

/**
 * A copy of `.flows/`, or all of the project when a script runs for real, as a git repository when `repo`.
 * Its worktrees go beside it, inside the same temp folder.
 */
export function scratch(project: string, whole: boolean, branch: string, repo: boolean): Space {
  const base = mkdtempSync(join(tmpdir(), "openflow-test-"))
  const root = join(base, "repo")
  const remove = () => rmSync(base, { recursive: true, force: true })
  try {
    mkdirSync(root)
    // A `.git` file points back into a real repository, so it is never copied.
    let ownGit = false
    try { ownGit = whole && lstatSync(join(project, ".git")).isDirectory() } catch { /* no git here */ }
    const skip = (source: string) => (relative(project, source) === ".git" ? !ownGit : leftOut(project, source))
    const from = whole ? project : join(project, ".flows")
    cpSync(from, whole ? root : join(root, ".flows"), { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE, filter: (source) => !skip(source) })
    if (ownGit) settle(root, "")
    else if (repo) freshRepo(root, branch, whole)
  } catch (e) {
    remove()
    throw e
  }
  return { root, remove }
}

/**
 * Scratch projects of one test command. Cases that need neither git nor the project's files share
 * one copy of `.flows/`, emptied of what a case left behind.
 */
export function scratches(project: string, branch: string) {
  let shared: (Space & { kept: Set<string> }) | undefined
  const entries = (root: string) => [...readdirSync(root), ...readdirSync(join(root, ".flows")).map((name) => join(".flows", name))]
  return {
    open(whole: boolean, repo: boolean): Space {
      if (whole || repo) return scratch(project, whole, branch, repo)
      if (!shared) {
        const made = scratch(project, false, branch, false)
        shared = { ...made, kept: new Set(entries(made.root)) }
      }
      const { root, kept } = shared
      return { root, remove: () => { for (const path of entries(root)) if (!kept.has(path)) rmSync(join(root, path), { recursive: true, force: true }) } }
    },
    close: () => shared?.remove(),
  }
}
