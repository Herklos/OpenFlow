// Owner gestures. Each is checked against the folded state, then journaled.
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { forwardIn, loopRegion } from "../def/index.ts"
import { applyRecord } from "../records/gesture.ts"
import type { FlowDef, Gesture, Json, RunState } from "../types.ts"
import { finishRun } from "./act.ts"
import { checkFields } from "./exec/human.ts"
import { prepareFlow } from "./exec/flow.ts"
import { TERMINAL, unitKey, type Unit } from "./fold.ts"
import { journalPath } from "./journal.ts"
import { newRunId, type Host, type Live } from "./live.ts"

/** What only the host adds to a start: a gesture from the inbox cannot carry these. */
export type HostStart = Omit<Extract<Gesture, { type: "start" }>, "trigger"> & { trigger?: RunState["trigger"]; cause?: RunState["cause"] }

export type Applied = { ok: true; run?: string; data?: Json } | { ok: false; error: string; message: string }

export type GestureHost = Host & {
  live(id: string): Live | undefined
  reopen(id: string): Live | undefined
  children(id: string): Live[]
  /** What `run_resumed` records so that budgets count from now. */
  allowance(live: Live): Record<string, unknown>
}

const no = (error: string, message: string): Applied => ({ ok: false, error, message })

export function applyGesture(host: GestureHost, gesture: Gesture): Applied {
  if (gesture.type === "start") return start(host, gesture)
  if (gesture.type === "retry") return retry(host, gesture)
  if (gesture.type === "record") return applyRecord(host.options.root, gesture, host.now())
  const live = host.live(gesture.run)
  if (!live) return host.lookup(gesture.run) ? no("finished", `run ${gesture.run} has finished`) : no("unknown_run", `no run ${gesture.run}`)
  if (gesture.type === "decide") return decide(host, live, gesture)
  if (gesture.type === "cancel") {
    finishRun(host, live, "cancelled", { code: "cancelled", message: gesture.note ?? "cancelled" })
    return { ok: true, run: live.id }
  }
  setPaused(host, live, gesture.type === "pause")
  return { ok: true, run: live.id }
}

function setPaused(host: GestureHost, live: Live, paused: boolean) {
  // A pause by the owner also takes over from a suspended provider or a daily cap, which would lift by themselves.
  const waits = live.fold.run.pause?.reason === "provider"
  const taken = paused && (waits || !!live.fold.dayPause)
  if (live.fold.paused !== paused || taken) host.emit(live, paused ? "run_paused" : "run_resumed", paused ? { reason: "owner" } : waits ? {} : host.allowance(live))
  for (const child of host.children(live.id)) setPaused(host, child, paused)
}

/** Runs of one flow are told apart by their title: with none given, the first line of the first required text input. */
function titleOf({ def, inputs }: { def: FlowDef; inputs: Record<string, Json> }): string | undefined {
  const key = Object.keys(def.inputs).find((k) => def.inputs[k]!.required && def.inputs[k]!.type === "string")
  const line = key === undefined ? "" : String(inputs[key] ?? "").trim().split("\n")[0]!.trim()
  if (line) return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

function start(host: GestureHost, gesture: HostStart): Applied {
  const { root } = host.options
  const id = gesture.run ?? newRunId(host.now(), randomBytes(2).toString("hex"))
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return no("invalid_run", `not a run id: ${id}`)
  // The same gesture may arrive twice from the inbox.
  if (existsSync(journalPath(root, id))) return host.lookup(id)?.flow === gesture.flow ? { ok: true, run: id } : no("run_exists", `run ${id} already exists`)
  const prepared = prepareFlow(root, host.options.config(), gesture.flow, gesture.inputs ?? {})
  if (!prepared.ok) return no(prepared.error, prepared.message)
  host.create(id, { ...prepared.data, trigger: gesture.trigger ?? "manual", cause: gesture.cause, title: gesture.title ?? titleOf(prepared.data) })
  return { ok: true, run: id }
}

function decide(host: GestureHost, live: Live, gesture: Extract<Gesture, { type: "decide" }>): Applied {
  const state = live.fold.run.nodes[gesture.node]
  const meta = live.fold.nodes[gesture.node]
  if (!state || !meta) return no("unknown_node", `no node "${gesture.node}"`)
  const asking = Object.values(meta.units).filter((u) => u.request)
  const unit: Unit | undefined = gesture.index === undefined && asking.length === 1 ? asking[0] : meta.units[unitKey(gesture.index)]
  const visit = (gesture as { visit?: number }).visit
  if (!meta.active || !unit?.request || (visit !== undefined && visit !== state.visit)) {
    const output = state.output as { by?: Json; choice?: Json } | undefined
    const passed = (unit?.output as typeof output)?.by === "due" ? (unit!.output as { choice: Json }) : output?.by === "due" ? output : undefined
    return no("stale", passed ? `the due date of "${gesture.node}" passed first: "${String(passed.choice)}" was taken` : `"${gesture.node}" is not waiting for this decision`)
  }
  const request = unit.request
  if (!request.options.some((o) => o.id === gesture.choice)) return no("invalid_choice", `choose one of: ${request.options.map((o) => o.id).join(", ")}`)
  const checked = checkFields(request.fields, (gesture.fields ?? {}) as Record<string, Json>)
  if ("problem" in checked) return no("invalid_fields", checked.problem)
  host.emit(live, "node_decided", { node: gesture.node, visit: state.visit, index: unit.index, choice: gesture.choice, note: gesture.note ?? "", fields: checked.fields, by: gesture.by ?? "owner" })
  return { ok: true, run: live.id }
}

function retryTargets(run: RunState, node?: string): string[] {
  if (node) return [node]
  if (run.error?.node) return [run.error.node]
  const found = run.def.nodes.map((n) => n.id).filter((id) => run.nodes[id]!.status === "failed" || run.nodes[id]!.status === "cancelled")
  // A run that went past failed items (`allow_failed`) retries the nodes that have them.
  return found.length ? found : run.def.nodes.map((n) => n.id).filter((id) => run.nodes[id]!.failed?.length)
}

function retry(host: GestureHost, gesture: Extract<Gesture, { type: "retry" }>): Applied {
  const run = host.lookup(gesture.run)
  if (!run) return no("unknown_run", `no run ${gesture.run}`)
  if (!TERMINAL.has(run.status)) return no("not_finished", `run ${run.id} is still ${run.status}`)
  if (run.parent) return no("child_run", `retry the parent run ${run.parent.run}`)
  const targets = retryTargets(run, gesture.node)
  if (!targets.length) return no("no_node", "name the node to retry from")
  const unknown = targets.find((id) => !run.nodes[id])
  if (unknown) return no("unknown_node", `no node "${unknown}"`)
  const unreached = targets.find((id) => run.nodes[id]!.visit === 0 && forwardIn(run.def, id).some((e) => run.edges[e.id]!.status === "pending"))
  if (unreached) return no("not_reached", `the run never got to "${unreached}"`)
  // Work that the end of the run cut off, or left failed with nowhere to go, would block joins for ever.
  const stuck = run.def.nodes.map((n) => n.id).filter((id) => {
    const state = run.nodes[id]!.status
    const handled = run.def.edges.some((e) => e.from === id && run.edges[e.id]!.status === "taken")
    return state === "cancelled" || (state === "failed" && !handled)
  })
  const reset = new Set([...targets, ...stuck].flatMap((id) => [id, ...loopRegion(run.def, id)]))
  const live = host.reopen(run.id)
  if (!live) return no("unknown_run", `no run ${gesture.run}`)
  const downstream = new Set(targets.flatMap((id) => loopRegion(run.def, id).filter((other) => other !== id)))
  host.emit(live, "run_retried", { node: gesture.node, reset: [...reset], forced: targets.filter((id) => !downstream.has(id)), ...(gesture.all ? { all: true } : {}) })
  return { ok: true, run: run.id }
}
