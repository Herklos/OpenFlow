// After an event is journaled: writes what the flow keeps for later runs.
import { existsSync } from "node:fs"
import type { Json } from "../../types.ts"
import { journalPath } from "../journal.ts"
import { unitKey, type Fold } from "../fold.ts"
import { markDone, saveValues } from "./store.ts"

const FINISHES = new Set(["attempt_finished", "node_decided", "node_finished"])

export function keep(root: string, fold: Fold, type: string, data: Record<string, unknown>) {
  if (!FINISHES.has(type) || typeof data.node !== "string") return
  const node = fold.run.def.nodes.find((n) => n.id === data.node)
  const meta = fold.nodes[data.node]
  if (!node || !meta) return
  const run = fold.run
  // Again when the node ends: a host that died after the journal and before the file catches up.
  const units = type === "node_finished" ? Object.values(meta.units) : [meta.units[unitKey(data.index as number | undefined)]]
  const done = units.filter((unit) => unit?.state === "done")
  // A called flow that `one_at_a_time` kept from starting did nothing: the item is for a later run.
  const worked = node.type === "flow" ? done.filter((unit) => (unit!.output ?? null) !== null || !unit!.child || existsSync(journalPath(root, unit!.child))) : done
  if (meta.once) {
    const keys = worked.map((unit) => meta.once![unit!.index!]!)
    if (keys.length) markDone(root, run.flow, node.id, keys, run.id)
  }
  if (node.type !== "set" || !node.save || !done.length) return
  const output = (done[0]!.output ?? {}) as Record<string, Json>
  saveValues(root, run.flow, Object.fromEntries(node.save.map((key) => [key, Object.hasOwn(output, key) ? output[key]! : null])))
}
