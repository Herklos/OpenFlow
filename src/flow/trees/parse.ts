// `repositories` of .flows/config.yaml, and `worktree` of an agent or script node.
import { at, didYouMean, knownKeys, Reader, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import type { FlowNode, FlowsConfig, Json, Repository, WorktreeOf } from "../types.ts"

export const TREE_KEYS = ["isolation", "worktree", "worktree_of"]

/** Whether the node gets a worktree of its own. */
export const ownsTree = (node: FlowNode): boolean => (node.type === "agent" || node.type === "script") && node.isolation === "worktree"

export function parseRepositories(problems: Problems, raw: Json | undefined): FlowsConfig["repositories"] {
  if (raw === undefined) return
  if (!isObject(raw)) return void problems.error("repositories", "must be a map such as {site: {path: ../site}}")
  return Object.fromEntries(Object.entries(raw).flatMap(([name, value]): [string, Repository][] => {
    const bad = (where: string, why: string) => { problems.error(where, why); return [] }
    const path = `repositories.${name}`
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return bad(path, "a name has letters, digits, - and _")
    if (typeof value === "string" && value) return [[name, { path: value }]]
    if (!isObject(value)) return bad(path, "needs a path, or a map with `path`")
    knownKeys(problems, path, value, ["path", "base_branch"])
    const reader = new Reader(problems, path, value)
    const folder = reader.string("path")
    const base = reader.string("base_branch")
    if (!folder) return bad(at(path, "path"), "is required: the folder of the repository, from the project folder")
    return [[name, { path: folder, ...(base === undefined ? {} : { base_branch: base }) }]]
  }))
}

/** `isolation` and `worktree`. Saying `worktree` is asking for one. */
export function parseTree(ctx: NodeContext, reader: Reader, item: boolean): { isolation: "none" | "worktree"; worktree?: WorktreeOf } {
  const isolation = reader.oneOf("isolation", ["none", "worktree"] as const)
  const raw = reader.object("worktree")
  if (!raw) return { isolation: isolation ?? "none" }
  const path = at(reader.path, "worktree")
  knownKeys(ctx.problems, path, raw, ["repository", "from", "branch"])
  if (isolation === "none") ctx.problems.error(path, "cannot be combined with isolation: none")
  const inner = new Reader(ctx.problems, path, raw)
  const out: WorktreeOf = {}
  for (const key of ["repository", "from", "branch"] as const) {
    const value = inner.string(key)
    if (value === undefined) continue
    checkTemplate(ctx, at(path, key), value, { item })
    out[key] = value
  }
  const known = Object.keys(ctx.config.repositories ?? {})
  if (out.repository !== undefined && !out.repository.includes("{{") && !known.includes(out.repository)) {
    ctx.problems.error(at(path, "repository"), `unknown repository "${out.repository}"${didYouMean(out.repository, known)}: declare it under \`repositories:\` in .flows/config.yaml`)
  }
  if (out.from !== undefined && out.branch !== undefined) ctx.problems.error(path, "say `from` (a branch of its own that starts there) or `branch` (that branch itself), not both")
  if (out.branch !== undefined && reader.get("proposals") !== undefined) ctx.problems.error(at(path, "branch"), "each proposal needs a branch of its own: use `from`")
  if (out.branch !== undefined && item && !/\b(item|index)\b/.test(out.branch)) ctx.problems.warn(at(path, "branch"), "every item works on the same branch, which only one can do at a time: name it after the item, or use `from`")
  return { isolation: "worktree", worktree: out }
}
