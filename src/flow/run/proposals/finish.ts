// The end of a node with proposals: which one goes on, and the worktrees of the others removed.
import { spawnSync } from "node:child_process"
import { gitBin, gitEnv } from "../../../root.ts"
import { evaluate } from "../../def/index.ts"
import type { Json, NodeError } from "../../types.ts"
import { homeOf } from "../exec/worktree.ts"
import { unitKey, type Fold, type Unit, type Worktree } from "../fold.ts"
import { scopeOf } from "../scope.ts"
import type { Picked } from "./fold.ts"
import { agreed, idOf, succeeded, type Proposing } from "./units.ts"

export type ProposalsResult = { status: "succeeded" | "failed"; output?: Json; error?: NodeError; picked?: Picked }

const failed = (code: string, message: string): ProposalsResult => ({ status: "failed", error: { code, message, retryable: false } })

export function proposalsResult(fold: Fold, node: Proposing): ProposalsResult {
  const meta = fold.nodes[node.id]!
  const done = succeeded(node, meta)
  const id = (unit: Unit) => idOf(meta.order!, unit.index!)
  const take = (unit: Unit, why: string): ProposalsResult => ({ status: "succeeded", output: unit.output ?? null, picked: { id: id(unit), index: unit.index!, why } })
  if (!done.length) {
    const first = meta.units[unitKey(meta.order![0])]?.error
    return failed("proposals_failed", `all ${node.proposals.count} proposals failed; the first: ${first?.message ?? first?.code ?? "unknown"}`)
  }
  const { pick, check, count } = node.proposals
  if (pick === "first_valid") {
    try {
      const found = done.find((unit) => !!evaluate(check!, { ...scopeOf(fold, node.id), output: unit.output ?? null }))
      return found ? take(found, `the first that passes ${check}`) : failed("no_valid_proposal", `none of the ${done.length} proposals passes ${check}`)
    } catch (e) {
      return failed("check_failed", `proposals.check: ${(e as Error).message}`)
    }
  }
  if (done.length === 1) return take(done[0]!, "the only proposal that succeeded")
  if (agreed(node, meta)) return take(done[0]!, `all ${done.length} proposals gave the same answer, so nobody was asked`)
  const picker = meta.units[unitKey(count)]!
  if (picker.state !== "done") return { status: "failed", error: picker.error ?? { code: "failed", message: "no proposal was picked" } }
  const answer = picker.output as { pick?: string; why?: string; choice?: string; note?: string; by?: string }
  const chosen = done.find((unit) => id(unit) === (answer.pick ?? answer.choice))
  if (!chosen) return failed("no_pick", "the answer names no proposal")
  return take(chosen, answer.why ?? (answer.note || `picked by ${answer.by ?? "a person"}`))
}

/** The alternatives that were not picked are thrown away, branch and all. */
export function dropTrees(root: string, trees: Worktree[]): void {
  const git = (home: string, args: string[]) => spawnSync(gitBin(), args, { cwd: home, encoding: "utf8", timeout: 60_000, env: gitEnv() })
  for (const tree of trees) {
    const home = homeOf(root, tree)
    git(home, ["worktree", "remove", "--force", tree.path])
    git(home, ["branch", "-D", tree.branch])
  }
}
