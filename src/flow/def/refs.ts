import type { InputSpec, Json } from "../types.ts"
import { at, type Problems } from "./check.ts"
import { isObject } from "./expr-eval.ts"
import { references } from "./expr-parse.ts"
import { segments, unsafePlaceholders } from "./template.ts"

/** What an expression may read where it is written. */
export type Allowed = { item?: boolean; edge?: boolean }
export type RefContext = { problems: Problems; inputs: Record<string, InputSpec>; nodes: Set<string> }

const NODE_FIELDS = ["output", "status", "error", "visit", "worktree"]

export function checkExpression(ctx: RefContext, path: string, expression: string, allowed: Allowed = {}): void {
  let found: string[]
  try {
    found = references(expression)
  } catch (error) {
    ctx.problems.error(path, (error as Error).message)
    return
  }
  for (const ref of found) {
    const [root = "", name, field] = ref.split(".")
    if (root === "inputs") {
      if (name !== undefined && !Object.hasOwn(ctx.inputs, name)) ctx.problems.error(path, `unknown input "${name}"`)
    } else if (root === "nodes") {
      if (name === undefined) continue
      if (!ctx.nodes.has(name)) ctx.problems.error(path, `unknown node "${name}"`)
      else if (field !== undefined && !NODE_FIELDS.includes(field)) ctx.problems.error(path, `a node has no "${field}"; use ${NODE_FIELDS.join(", ")}`)
    } else if (root === "item" || root === "index") {
      if (!allowed.item) ctx.problems.error(path, `"${root}" exists only under for_each`)
    } else if (root === "output" || root === "status" || root === "error") {
      if (!allowed.edge) ctx.problems.error(path, `"${root}" exists only on an edge; use nodes.<id>.${root}`)
    } else if (root !== "run") ctx.problems.error(path, `unknown name "${root}"`)
  }
}

export function checkTemplate(ctx: RefContext, path: string, value: Json, allowed: Allowed = {}, shell = false): void {
  if (Array.isArray(value)) return value.forEach((item, i) => checkTemplate(ctx, at(path, i), item, allowed, shell))
  if (isObject(value)) return Object.entries(value).forEach(([key, item]) => checkTemplate(ctx, at(path, key), item, allowed, shell))
  if (typeof value !== "string" || !value.includes("{{")) return
  try {
    const parts = segments(value)
    for (const part of parts) if ("expr" in part) checkExpression(ctx, path, part.expr, allowed)
    if (shell && unsafePlaceholders(value, parts).length) {
      ctx.problems.error(path, 'a {{ }} inside quotes, a comment, a heredoc or after "$" or "\\" cannot be quoted safely; write it bare, the value is quoted for you')
    }
  } catch (error) {
    ctx.problems.error(path, (error as Error).message)
  }
}
