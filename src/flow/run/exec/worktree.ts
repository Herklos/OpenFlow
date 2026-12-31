// A node with its own worktree. Worktrees are never removed here, so uncommitted work is never lost.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve, sep } from "node:path"
import { gitBin, gitEnv } from "../../../root.ts"
import { currentBranch, headOf } from "../../../worktree.ts"
import type { FlowsConfig, WorktreeOf } from "../../types.ts"
import { TERMINAL, type Worktree } from "../fold.ts"
import { listRuns } from "../read.ts"

const git = (cwd: string, args: string[]) => spawnSync(gitBin(), args, { cwd, encoding: "utf8", timeout: 60_000, env: gitEnv() })

/** The folder of a declared repository. */
export const repositoryPath = (root: string, path: string) => (path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : resolve(root, path))

/** Whose repository a worktree belongs to. */
export const homeOf = (root: string, tree: Worktree) => tree.checkout ?? root

/** Why a folder cannot be used as a repository. */
export function repositoryProblem(path: string): string | undefined {
  if (!existsSync(path)) return `${path} does not exist`
  const top = git(path, ["rev-parse", "--is-inside-work-tree"])
  return top.status === 0 && top.stdout.trim() === "true" ? undefined : `${path} is not a git repository`
}

const known = (home: string, ref: string) => git(home, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]).status === 0
const isBranch = (home: string, name: string) => git(home, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`]).status === 0

/** `name` as a remote has it, when only one does. */
function remoteOf(home: string, name: string): string | undefined {
  const found = git(home, ["for-each-ref", "--format=%(refname:short)", "refs/remotes"]).stdout.split("\n").filter((ref) => ref.slice(ref.indexOf("/") + 1) === name)
  return found.length === 1 ? found[0] : undefined
}

/** A branch, tag or commit as git can start from it. */
function startOf(home: string, ref: string): string {
  if (known(home, ref)) return ref
  const remote = remoteOf(home, ref)
  if (remote) return remote
  throw new Error(`${home} has no branch, tag or commit "${ref}": fetch it first`)
}

export type Asked = { root: string; config: FlowsConfig; run: string; node: string; index?: number; /** Rendered. */ want?: WorktreeOf; /** `openflow test`: what is named need not exist. */ pretend?: boolean }

export function planWorktree({ root, config, run, node, index, want: said = {}, pretend }: Asked): Worktree {
  // Left empty, as an optional input is, `repository` and `from` say nothing. An empty `branch` is a mistake.
  const want = Object.fromEntries(Object.entries(said).filter(([key, value]) => value || key === "branch")) as WorktreeOf
  for (const [key, value] of Object.entries(want)) if (!value || value.startsWith("-") || /[\s\0]/.test(value)) throw new Error(`worktree.${key} is ${value ? `"${value}", which is not a name git takes` : "empty"}`)
  const repository = want.repository === undefined ? undefined : config.repositories && Object.hasOwn(config.repositories, want.repository) ? config.repositories[want.repository] : undefined
  if (want.repository !== undefined && !repository && !pretend) throw new Error(`unknown repository "${want.repository}": declare it under \`repositories:\` in .flows/config.yaml`)
  const elsewhere = repository && !pretend ? repositoryPath(root, repository.path) : undefined
  const home = elsewhere ?? root
  const problem = elsewhere && repositoryProblem(elsewhere)
  if (problem) throw new Error(`repository "${want.repository}": ${problem}`)
  const dir = config.worktrees_dir ? resolve(root, config.worktrees_dir) : join(dirname(home), `${basename(home)}-flows`)
  const suffix = index === undefined ? "" : `.${index}`
  const usual = (repository && !pretend ? repository.base_branch : config.base_branch) ?? currentBranch(home) ?? headOf(home) ?? "HEAD"
  const place = { ...(want.repository === undefined ? {} : { repository: want.repository, checkout: home }) }
  if (want.branch === undefined) {
    const base = want.from === undefined ? (elsewhere ? startOf(home, usual) : usual) : pretend && !known(home, want.from) ? usual : startOf(home, want.from)
    return { path: join(dir, `${run}-${node}${suffix}`), branch: `flow/${run}/${node}${suffix}`, base, ...place }
  }
  const { branch } = want
  if (git(home, ["check-ref-format", "--branch", branch]).status !== 0) throw new Error(`"${branch}" is not the name of a branch`)
  if (pretend && !isBranch(home, branch)) return { path: join(dir, `${run}-${node}${suffix}`), branch, base: usual, ...place }
  if (!isBranch(home, branch) && !remoteOf(home, branch)) throw new Error(`${home} has no branch "${branch}": fetch or create it first`)
  const mark = createHash("sha256").update(`${want.repository ?? ""}\0${branch}`).digest("hex").slice(0, 6)
  const path = join(dir, `${[...(want.repository === undefined ? [] : [want.repository]), branch.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 60)].join("-")}-${mark}`)
  // The work of a branch is what it has over the usual one; the usual one itself is compared with where it is now.
  const base = usual === branch || !known(home, usual) ? headOfBranch(home, branch) : usual
  return { path, branch, base, chosen: true, ...place }
}

const headOfBranch = (home: string, branch: string) => git(home, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${isBranch(home, branch) ? branch : remoteOf(home, branch)}^{commit}`]).stdout.trim() || "HEAD"

/** The worktree of a chosen branch is kept from run to run: a new one takes it over only when nobody works in it and nothing is left in it. */
export function takeChosen(root: string, run: string, tree: Worktree): void {
  if (!tree.chosen) return
  for (const other of listRuns(root)) {
    if (other.id !== run && !TERMINAL.has(other.status) && Object.values(other.nodes).some((node) => node.worktree?.path === tree.path)) throw new Error(`the branch "${tree.branch}" is at work in the run ${other.id}`)
  }
  if (!existsSync(tree.path)) return
  if (git(tree.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim() !== tree.branch) throw new Error(`${tree.path} is no longer on "${tree.branch}"`)
  if (git(tree.path, ["status", "--porcelain"]).stdout.trim()) throw new Error(`${tree.path} holds changes an earlier run did not commit: commit or remove them`)
}

const HOST_START = Date.now() - process.uptime() * 1000

/** A git cut off while it wrote leaves its lock, and every later command refuses. One older than this host is nobody's: what the last host had at work was stopped. */
function unlock(path: string) {
  for (const name of ["index.lock", "HEAD.lock"]) {
    const file = git(path, ["rev-parse", "--path-format=absolute", "--git-path", name]).stdout.trim()
    try { if (file && statSync(file).mtimeMs < HOST_START) rmSync(file) } catch { /* there is none */ }
  }
}

/** Creates the worktree on first use; later visits find it. Throws with git's message. */
export function ensureTree(root: string, tree: Worktree): void {
  const home = homeOf(root, tree)
  if ([root, home].some((one) => resolve(tree.path).startsWith(resolve(one) + sep))) throw new Error("worktrees_dir is inside the checkout")
  if (existsSync(tree.path)) {
    if (!existsSync(join(tree.path, ".git"))) throw new Error(`${tree.path} exists and is not a worktree`)
    unlock(tree.path)
    return
  }
  mkdirSync(dirname(tree.path), { recursive: true })
  const add = isBranch(home, tree.branch) ? [tree.path, tree.branch]
    : tree.chosen ? ["--track", "-b", tree.branch, tree.path, remoteOf(home, tree.branch) ?? tree.base]
      : ["-b", tree.branch, tree.path, tree.base]
  const added = git(home, ["worktree", "add", ...add])
  if (added.status !== 0) throw new Error((added.stderr || added.stdout || "git worktree add failed").trim().slice(0, 500))
}
