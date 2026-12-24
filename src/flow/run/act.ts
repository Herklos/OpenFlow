// Carries out one step the scheduler chose.
import { evaluate } from "../def/index.ts"
import type { FlowNode, Json, NodeError } from "../types.ts"
import { resolveEdges, runOutputs } from "./edges.ts"
import { childOutcome } from "./exec/flow.ts"
import { interruptedRequest } from "./exec/human.ts"
import { fail, messageOf } from "./exec/outcome.ts"
import { unitKey } from "./fold.ts"
import { createChild, finishAttempt, launch } from "./launch.ts"
import type { Host, Live, Position } from "./live.ts"
import type { Action } from "./scheduler.ts"
import { scopeOf } from "./scope.ts"

export function finishRun(host: Host, live: Live, status: "succeeded" | "failed" | "cancelled", error?: NodeError & { node?: string }) {
  let outputs: Record<string, Json> | undefined
  if (status === "succeeded") {
    try { outputs = runOutputs(live.fold) } catch (e) {
      status = "failed"
      error = { code: "outputs_failed", message: messageOf(e) }
    }
  }
  host.emit(live, "run_finished", { status, outputs, error })
}

function expand(live: Live, node: FlowNode): { items?: Json[]; invalid?: NodeError } {
  if (!node.for_each) return {}
  try {
    const items = evaluate(node.for_each.items, scopeOf(live.fold))
    if (Array.isArray(items)) return { items }
    return { items: [], invalid: { code: "invalid_items", message: `for_each.items is not a list: ${node.for_each.items}`, retryable: false } }
  } catch (e) {
    return { items: [], invalid: { code: "invalid_items", message: messageOf(e), retryable: false } }
  }
}

function nodeResult(live: Live, node: FlowNode): { status: "succeeded" | "failed"; output?: Json; error?: NodeError } {
  const meta = live.fold.nodes[node.id]!
  if (meta.invalid) return { status: "failed", error: meta.invalid }
  if (!node.for_each) {
    const unit = meta.units[""]!
    return unit.state === "done" ? { status: "succeeded", output: unit.output ?? null } : { status: "failed", output: unit.output, error: unit.error }
  }
  const units = (meta.items ?? []).map((_, i) => meta.units[unitKey(i)]!)
  const output = units.map((u) => (u.state === "done" ? u.output ?? null : null))
  const bad = units.filter((u) => u.state !== "done")
  if (!bad.length) return { status: "succeeded", output }
  return { status: "failed", output, error: { code: "items_failed", message: `${bad.length} of ${units.length} items failed; item ${bad[0]!.index}: ${bad[0]!.error?.message ?? ""}` } }
}

export function act(host: Host, live: Live, action: Action) {
  if (action.t === "run_start") return host.emit(live, "run_started", {})
  if (action.t === "finish") return finishRun(host, live, action.status, action.error)
  if (action.t === "resolve") return host.emit(live, "edges_resolved", resolveEdges(live.fold, action.node))
  const node = live.fold.run.def.nodes.find((n) => n.id === action.node)!
  const state = live.fold.run.nodes[node.id]!
  if (action.t === "skip") return host.emit(live, "node_skipped", { node: node.id })
  if (action.t === "start_node") return host.emit(live, "node_started", { node: node.id, visit: state.visit + 1, ...expand(live, node) })
  if (action.t === "node_done") return host.emit(live, "node_finished", { node: node.id, visit: state.visit, ...nodeResult(live, node) })
  if (action.t === "start_unit") return launch(host, live, node, action.index)

  const unit = live.fold.nodes[node.id]!.units[unitKey(action.index)]!
  const at: Position = { node: node.id, visit: state.visit, index: action.index, attempt: unit.attempts }
  if (action.t === "fail_unit") return finishAttempt(host, live, at, { status: "failed", error: action.error })
  if (action.t === "wait_done") return finishAttempt(host, live, at, { status: "succeeded", output: null })
  if (action.t === "ask") return host.emit(live, "node_waiting", { ...at, request: interruptedRequest(node.id, host.now().toISOString()) })
  if (action.t === "child_waiting") return host.emit(live, "node_waiting", { ...at, child: action.waiting })
  if (action.t === "child_done") return finishAttempt(host, live, at, childOutcome(action.child))
  if (node.type !== "flow") return finishAttempt(host, live, at, fail("subflow_failed", "not a flow node", false))
  createChild(host, live, node, at, unit.child!)
}
