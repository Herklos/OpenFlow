// The agent attempts at work in the runs a host holds, with what each has used so far.
import type { Worker } from "../../limits/stop.ts"
import { asksModel, type Talker } from "../../talk/node.ts"
import type { FlowsConfig } from "../../types.ts"
import type { Unit } from "../fold.ts"
import { jobKey, type Live, type Position } from "../live.ts"
import { isProposing, variant } from "../proposals/units.ts"
import { readUsed, type Used } from "./usage.ts"

export type Seen = { root: string; config(): FlowsConfig; live(id: string): Live | undefined; lives(): Iterable<Live> }

export type Working = Worker & {
  live: Live
  /** The run and its parents, the top one last. */
  chain: Live[]
  node: Talker
  unit: Unit
  at: Position
  used?: Used
}

export function chainOf(seen: Pick<Seen, "live">, live: Live): Live[] {
  const out = [live]
  for (let parent = live.fold.run.parent; parent; ) {
    const next = seen.live(parent.run)
    if (!next) break
    out.push(next)
    parent = next.fold.run.parent
  }
  return out
}

export function working(seen: Seen): Working[] {
  const out: Working[] = []
  for (const live of seen.lives()) {
    for (const declared of live.fold.run.def.nodes) {
      const meta = live.fold.nodes[declared.id]!
      if (!meta.active || !asksModel(declared)) continue
      const chain = chainOf(seen, live)
      // The flow that says what to do with a call at work is the nearest one that says anything.
      const over = chain.map((l) => l.fold.run.def.budget?.on_over).find(Boolean) ?? seen.config().limits?.on_over ?? "stop"
      for (const unit of Object.values(meta.units)) {
        if (unit.state !== "running" || unit.attempt?.status !== "running") continue
        const at = { node: declared.id, visit: live.fold.run.nodes[declared.id]!.visit, index: unit.index, attempt: unit.attempts }
        const used = readUsed(seen.root, live.id, at)
        const node = declared.type === "agent" && isProposing(declared) ? variant(declared, meta, unit.index!) : declared
        out.push({
          key: `${live.id}/${jobKey(at)}`, live, chain, node, unit, at, used, started: unit.started_at!,
          cost: used?.usage.cost_usd ?? 0, tokens: (used?.usage.input_tokens ?? 0) + (used?.usage.output_tokens ?? 0),
          stopping: !!live.jobs.get(jobKey(at))?.stop, finish: over === "finish",
        })
      }
    }
  }
  return out
}
