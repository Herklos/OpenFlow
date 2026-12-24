// Removes finished runs older than runs.keep_days, unless their worktrees still hold work.
import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { gitBin, gitEnv } from "../../root.ts"
import { TERMINAL } from "../run/fold.ts"
import { runDir } from "../run/journal.ts"
import { listRuns, readEvents } from "../run/read.ts"
import type { RunState } from "../types.ts"

type Tree = { path: string; branch: string; base: string }

const git = (cwd: string, args: string[]) => spawnSync(gitBin(), args, { cwd, encoding: "utf8", timeout: 8000, env: gitEnv() })

const merged = (root: string, commit: string, base: string) => git(root, ["merge-base", "--is-ancestor", commit, base]).status === 0

/** Every worktree the run ever had, items of a fan-out included. */
function trees(root: string, run: string): Tree[] {
  const found = new Map<string, Tree>()
  for (const event of readEvents(root, run)) {
    const tree = event.data.worktree as Tree | undefined
    if (event.type === "attempt_started" && tree) found.set(tree.path, tree)
  }
  return [...found.values()]
}

/** No uncommitted change and nothing that `base` lacks. Anything git cannot answer counts as work. */
function disposable(root: string, tree: Tree): boolean {
  const branch = git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${tree.branch}`]).status === 0
  if (branch && !merged(root, tree.branch, tree.base)) return false
  if (!existsSync(tree.path)) return true
  const status = git(tree.path, ["status", "--porcelain"])
  if (status.status !== 0 || status.stdout.trim()) return false
  const head = git(tree.path, ["rev-parse", "HEAD"])
  return head.status === 0 && merged(root, head.stdout.trim(), tree.base)
}

function remove(root: string, tree: Tree): boolean {
  if (existsSync(tree.path) && git(root, ["worktree", "remove", tree.path]).status !== 0) return false
  git(root, ["branch", "-d", tree.branch])
  return true
}

export function pruneRuns(root: string, keepDays: number, now: number, log: (line: string) => void): string[] {
  const cutoff = now - keepDays * 86_400_000
  const runs = listRuns(root)
  const open = new Set(runs.filter((run) => !TERMINAL.has(run.status)).map((run) => run.id))
  const old = (run: RunState) => TERMINAL.has(run.status) && !!run.ended_at && Date.parse(run.ended_at) < cutoff
  const gone: string[] = []
  for (const run of runs.filter(old)) {
    // A parent that is still going reads its finished children.
    if (run.parent && open.has(run.parent.run)) continue
    try {
      const own = trees(root, run.id)
      if (!own.every((tree) => disposable(root, tree))) continue
      if (!own.every((tree) => remove(root, tree))) continue
      rmSync(runDir(root, run.id), { recursive: true, force: true })
      gone.push(run.id)
    } catch (e) {
      log(`prune of ${run.id}: ${(e as Error).message}`)
    }
  }
  return gone
}
