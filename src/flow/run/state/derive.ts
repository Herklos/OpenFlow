// How the nodes and the run read once an event is folded: nothing here is in the journal.
import { proposalsOf } from "../proposals/fold.ts"
import type { NodeState } from "../../types.ts"
import { TERMINAL, type Fold, type NodeMeta, type Unit } from "../fold.ts"

export function derive(fold: Fold, touched?: string) {
  const run = fold.run
  // A pause or a resume names no node and changes how every node at work reads.
  for (const id of touched ? [touched] : Object.keys(fold.nodes)) deriveNode(run.nodes[id]!, fold.nodes[id]!, fold.paused ? fold.pausedAt : undefined)
  if (TERMINAL.has(run.status) && run.ended_at) return
  if (!fold.started) run.status = "queued"
  else if (fold.paused) run.status = "paused"
  else {
    const active = Object.entries(fold.nodes).filter(([, m]) => m.active).map(([id]) => run.nodes[id]!.status)
    run.status = active.length && active.every((s) => s === "waiting") ? "waiting" : "running"
  }
}

const waits = (u: Unit) => !!u.request || (u.state === "running" && (!!u.until || !!u.awaits || !!u.childWaiting))

function deriveNode(node: NodeState, meta: NodeMeta, paused: string | undefined) {
  delete node.held
  delete node.awaits
  const units = Object.values(meta.units)
  if (node.items) {
    node.items.done = units.filter((u) => u.state === "done").length
    node.items.failed = units.filter((u) => u.state === "failed").length
  }
  const artifacts = units.flatMap((u) => u.artifacts ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  if (artifacts.length) node.artifacts = artifacts
  if (!meta.active) return
  if (meta.held) node.held = meta.held
  if (meta.order) proposalsOf(node, meta)
  const waiting = units.find((u) => u.state === "running" && u.awaits)?.awaits
  if (waiting) node.awaits = waiting
  node.request = units.find((u) => u.request)?.request
  if (units.some((u) => u.state === "running" && !waits(u))) node.status = "running"
  else if (units.some(waits)) node.status = "waiting"
  else if (units.some((u) => u.state === "failed") && !node.items) node.status = "retrying"
  else if (units.some((u) => u.state === "interrupted")) node.status = "interrupted"
  else node.status = "running"
  // Under a pause nothing new starts: a node with no attempt of its own at work is held, not running.
  const busy = units.some((u) => u.state === "running" && !waits(u) && !u.child)
  if (paused && !busy && (node.status === "running" || node.status === "retrying")) {
    node.status = "waiting"
    node.held = { why: "paused", since: paused }
  }
}
