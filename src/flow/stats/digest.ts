// One run reduced to the facts the figures are made of. Pure: a journal in, plain data out.
import { foldAll } from "../run/fold.ts"
import type { FlowEvent, HumanRequest, NodeType, RunStatus } from "../types.ts"

export type AttemptFact = { node: string; type: NodeType; ms?: number; failed: boolean; model?: string; cost: number; input: number; output: number }
/** Open while `to` is missing. */
export type WaitFact = { node: string; from: number; to?: number }
export type RunFacts = {
  id: string
  flow: string
  parent?: string
  status: RunStatus
  created: number
  duration?: number
  /** Set with `duration`. */
  ended?: number
  visits: Record<string, { type: NodeType; visits: number }>
  attempts: AttemptFact[]
  waits: WaitFact[]
  loops: number
  /** Set when a node with `independent_of` came to a first result: true when none of them sent the run back. */
  first_pass?: boolean
}

export function digest(events: FlowEvent[], id: string): RunFacts | undefined {
  const fold = foldAll(events, id)
  if (!fold) return
  const run = fold.run
  const types = new Map(run.def.nodes.map((n) => [n.id, n]))
  const reviewers = new Set(run.def.nodes.flatMap((n) => (n.type === "agent" && n.independent_of.length ? [n.id] : [])))
  const open = new Map<string, WaitFact>()
  const waits: WaitFact[] = []
  const succeeded = new Map<string, boolean>()
  const reviewed = new Set<string>()
  let loops = 0
  let firstPass: boolean | undefined
  const close = (at: number, which: (key: string, wait: WaitFact) => boolean) => {
    for (const [key, wait] of open) {
      if (!which(key, wait)) continue
      wait.to = at
      open.delete(key)
    }
  }
  for (const event of events) {
    const at = Date.parse(event.ts)
    const d = event.data as { node?: string; index?: number; request?: HumanRequest; status?: string; loop?: { reset: string[] }; reset?: string[] }
    const key = `${d.node}/${d.index ?? ""}`
    if (event.type === "node_waiting" && d.request && !open.has(key)) {
      const wait: WaitFact = { node: d.node!, from: at }
      waits.push(wait)
      open.set(key, wait)
    } else if (event.type === "node_decided") close(at, (k) => k === key)
    else if (event.type === "node_started") close(at, (_, w) => w.node === d.node)
    else if (event.type === "run_finished") close(at, () => true)
    else if (event.type === "node_finished" && !succeeded.has(d.node!)) succeeded.set(d.node!, d.status === "succeeded")
    else if (event.type === "edges_resolved") {
      if (d.loop) {
        loops++
        close(at, (_, w) => d.loop!.reset.includes(w.node))
      }
      if (reviewers.has(d.node!) && !reviewed.has(d.node!)) {
        reviewed.add(d.node!)
        firstPass = (firstPass ?? true) && !d.loop && succeeded.get(d.node!) === true
      }
    }
  }
  const attempts: AttemptFact[] = []
  const visits: RunFacts["visits"] = {}
  for (const node of Object.values(run.nodes)) {
    const type = types.get(node.id)!.type
    if (node.visit > 0) visits[node.id] = { type, visits: node.visit }
    for (const a of node.attempts) {
      // A subflow's usage is counted in its own run, never a second time here.
      const usage = type === "flow" ? undefined : a.usage
      attempts.push({
        node: node.id, type, failed: a.status === "failed" && a.error?.code !== "over_budget", model: type === "agent" || type === "chat" ? (a.model_unused ? undefined : a.model) ?? "(provider default)" : undefined,
        ms: a.ended_at && (a.status === "succeeded" || a.status === "failed") ? Date.parse(a.ended_at) - Date.parse(a.started_at) : undefined,
        cost: usage?.cost_usd ?? 0, input: usage?.input_tokens ?? 0, output: usage?.output_tokens ?? 0,
      })
    }
  }
  const ended = (run.status === "succeeded" || run.status === "failed") && run.ended_at && run.started_at
  return {
    id: run.id, flow: run.flow, parent: run.parent?.run, status: run.status, created: Date.parse(run.created_at),
    duration: ended ? Date.parse(run.ended_at!) - Date.parse(run.first_started_at ?? run.started_at!) : undefined,
    ...(ended ? { ended: Date.parse(run.ended_at!) } : {}),
    visits, attempts, waits, loops, first_pass: firstPass,
  }
}
