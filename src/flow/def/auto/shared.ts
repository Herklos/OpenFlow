// Items of a for_each node share a folder: a file they all collect is written by each of them.
import type { FlowNode } from "../../types.ts"
import { ownsTree } from "../../trees/parse.ts"
import type { Problems } from "../check.ts"
import { references } from "../expr-parse.ts"
import { segments } from "../template.ts"

const perItem = (text: string): boolean => {
  try {
    return segments(text).some((part) => "expr" in part && references(part.expr).some((ref) => ref === "index" || ref.split(".")[0] === "item"))
  } catch {
    return true
  }
}

export function sharedArtifacts(problems: Problems, nodes: FlowNode[]): void {
  const own = (node: FlowNode): boolean => {
    if (ownsTree(node)) return true
    if ((node.type !== "agent" && node.type !== "script") || node.worktree_of === undefined) return false
    const lender = nodes.find((n) => n.id === node.worktree_of)
    return !!lender?.for_each && own(lender)
  }
  for (const node of nodes) {
    if (!node.for_each || !node.artifacts?.length || own(node)) continue
    if (node.type === "script" && node.cwd !== undefined && perItem(node.cwd)) continue
    node.artifacts.forEach((glob, i) => {
      if (perItem(glob)) return
      problems.warn(`nodes.${node.id}.artifacts.${i}`, `every item collects "${glob}", so items can overwrite each other's file: put {{ index }} in the path, or give the node \`isolation: worktree\``)
    })
  }
}
