// `type: git` triggers: where a branch points, and what changed since. git gets an argument array, never a shell.
import { spawnSync } from "node:child_process"
import { matchesGlob } from "node:path"
import { gitBin, gitEnv } from "../../root.ts"

const git = (root: string, args: string[]) => spawnSync(gitBin(), args, { cwd: root, encoding: "utf8", timeout: 8000, env: gitEnv(), maxBuffer: 32 * 1024 * 1024 })

/** The checked out branch. Undefined when HEAD is detached or this is not a repository. */
export function currentBranch(root: string): string | undefined {
  const run = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"])
  return run.status === 0 ? run.stdout.trim() || undefined : undefined
}

/** The commit `branch` points at. Undefined when it does not exist. */
export function branchHead(root: string, branch: string): string | undefined {
  const run = git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/heads/${branch}^{commit}`])
  return run.status === 0 ? run.stdout.trim() : undefined
}

/** Whether a move is one the trigger asks for. Compares the two trees, so a rebase or a reset is a change like any other. */
export function movedPaths(root: string, before: string, after: string, paths: string[] | undefined): boolean {
  if (!paths) return true
  const run = git(root, ["diff", "--name-only", "--no-renames", "--relative", "-z", before, after, "--"])
  if (run.status !== 0) throw new Error(`cannot compare ${before.slice(0, 12)} with ${after.slice(0, 12)}: ${run.stderr.trim().split("\n")[0] ?? "git diff failed"}`)
  return run.stdout.split("\0").some((file) => file !== "" && paths.some((glob) => matchesGlob(file, glob)))
}
