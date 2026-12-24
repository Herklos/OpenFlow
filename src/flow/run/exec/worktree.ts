// A node with its own worktree. Worktrees are never removed here, so uncommitted work is never lost.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"
import { gitBin, gitEnv } from "../../../root.ts"
import { currentBranch, headOf } from "../../../worktree.ts"
import type { FlowsConfig } from "../../types.ts"
import type { Worktree } from "../fold.ts"

export function planWorktree(root: string, config: FlowsConfig, run: string, node: string, index?: number): Worktree {
  const dir = config.worktrees_dir ? resolve(root, config.worktrees_dir) : join(dirname(root), `${basename(root)}-flows`)
  const suffix = index === undefined ? "" : `.${index}`
  return { path: join(dir, `${run}-${node}${suffix}`), branch: `flow/${run}/${node}${suffix}`, base: config.base_branch ?? currentBranch(root) ?? headOf(root) ?? "HEAD" }
}

/** Creates the worktree on first use; later visits find it. Throws with git's message. */
export function ensureTree(root: string, tree: Worktree): void {
  if (resolve(tree.path).startsWith(resolve(root) + sep)) throw new Error("worktrees_dir is inside the checkout")
  if (existsSync(tree.path)) {
    if (!existsSync(join(tree.path, ".git"))) throw new Error(`${tree.path} exists and is not a worktree`)
    return
  }
  mkdirSync(dirname(tree.path), { recursive: true })
  const git = (args: string[]) => spawnSync(gitBin(), args, { cwd: root, encoding: "utf8", timeout: 60_000, env: gitEnv() })
  const known = git(["rev-parse", "--verify", "--quiet", `refs/heads/${tree.branch}`]).status === 0
  const added = git(known ? ["worktree", "add", tree.path, tree.branch] : ["worktree", "add", "-b", tree.branch, tree.path, tree.base])
  if (added.status !== 0) throw new Error((added.stderr || added.stdout || "git worktree add failed").trim().slice(0, 500))
}
