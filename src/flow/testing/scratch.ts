// The throwaway project a case runs in. Nothing here writes to the user's project.
import { spawnSync } from "node:child_process"
import { appendFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, sep } from "node:path"
import { gitBin, gitEnv } from "../../root.ts"

const HOST_FILES = ["runs", "inbox", "state", ".lock", "tests", "records", "secrets.env"].map((name) => join(".flows", name))

function git(cwd: string, args: string[]) {
  const done = spawnSync(gitBin(), args, { cwd, encoding: "utf8", env: gitEnv(), timeout: 60_000 })
  if (done.status !== 0) throw new Error(`git ${args[0]} in the scratch copy failed: ${done.stderr || done.error?.message}`)
}

/**
 * A git repository holding `.flows/`, or all of the project when a script runs for real.
 * Its worktrees go beside it, inside the same temp folder.
 */
export function scratch(project: string, whole: boolean, branch: string) {
  const base = mkdtempSync(join(tmpdir(), "openflow-test-"))
  const root = join(base, "repo")
  const remove = () => rmSync(base, { recursive: true, force: true })
  try {
    mkdirSync(root)
    // A `.git` file points back into a real repository, so it is never copied.
    let ownGit = false
    try { ownGit = whole && lstatSync(join(project, ".git")).isDirectory() } catch { /* no git here */ }
    const skip = (source: string) => {
      const path = relative(project, source)
      if (path === ".git") return !ownGit
      if (HOST_FILES.includes(path)) return true
      if (!lstatSync(source).isSymbolicLink()) return false
      const target = readlinkSync(source)
      return isAbsolute(target) && (target === project || target.startsWith(project + sep))
    }
    const from = whole ? project : join(project, ".flows")
    cpSync(from, whole ? root : join(root, ".flows"), { recursive: true, verbatimSymlinks: true, filter: (source) => !skip(source) })
    if (!ownGit) git(root, ["init", "-q", "-b", branch])
    const user = ownGit ? "" : "[user]\n\tname = openflow test\n\temail = test@openflow.invalid\n"
    appendFileSync(join(root, ".git", "config"), `${user}[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[core]\n\thooksPath = /dev/null\n`)
    if (!ownGit) {
      appendFileSync(join(root, ".git", "info", "exclude"), ".flows/runs/\n")
      if (whole) git(root, ["add", "-A"])
      git(root, ["commit", "-q", "--allow-empty", "-m", "scratch"])
    }
  } catch (e) {
    remove()
    throw e
  }
  return { root, remove }
}
