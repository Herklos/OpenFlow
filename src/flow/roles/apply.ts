// `role:` on a node: the role's settings are filled into the node before it is read, so the run pins them.
import { at, didYouMean } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import type { Json } from "../types.ts"
import { loadRole, merge, roleFile, roleNames, type Role } from "./load.ts"

/** The role named at `path`, its problems reported there. Undefined when there is none. */
export function roleAt(ctx: NodeContext, path: string, name: Json | undefined): Role | undefined {
  if (name === undefined || name === null) return
  if (typeof name !== "string") return void ctx.problems.error(path, "must be the name of a file in .flows/roles/")
  const known = roleNames(ctx.root)
  if (!known.includes(name)) {
    return void ctx.problems.error(path, `unknown role "${name}"${didYouMean(name, known)}. Write ${roleFile(name)}${known.length ? ` or use ${known.join(", ")}` : ""}`)
  }
  const role = loadRole(ctx.root, ctx.config, name)
  for (const p of role.problems) {
    const message = `${roleFile(name)}: ${p.path ? `${p.path}: ` : ""}${p.message}`
    if (p.severity === "error") ctx.problems.error(path, message)
    else ctx.problems.warn(path, message)
  }
  return role
}

/**
 * What the node says wins over its role, and the role over the flow's defaults. `body` goes before the node's `system`.
 */
export function withRole(ctx: NodeContext, id: string, node: Record<string, Json>, defaults: Record<string, Json>): { node: Record<string, Json>; body?: string } {
  const type = node.type
  if (type !== "agent" && type !== "chat") return { node }
  const fallback = isObject(defaults[type]) ? (defaults[type] as Record<string, Json>).role : undefined
  const role = roleAt(ctx, at(`nodes.${id}`, "role"), node.role ?? fallback)
  if (!role) return { node }
  const mine = { ...role.settings }
  if (type === "chat") delete mine.isolation
  // A node that borrows a worktree does not get one of its own.
  if (node.worktree_of !== undefined) delete mine.isolation
  const merged = { ...node, ...merge(mine, node), role: role.name }
  return { node: merged, body: role.body || undefined }
}
