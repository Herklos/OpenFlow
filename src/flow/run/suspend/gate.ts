// What a suspension does to runs: an agent attempt with no usable provider pauses the run tree, and lifting it lets the tree go on.
import { asksModel, type Talker } from "../../talk/node.ts"
import type { FlowNode, FlowsConfig } from "../../types.ts"
import type { Live } from "../live.ts"
import { heldKey } from "../state/held.ts"
import { claim, isSuspended, list, providerOf } from "./index.ts"

export type GateHost = {
  root: string
  config(): FlowsConfig
  live(id: string): Live | undefined
  children(id: string): Live[]
  emit(live: Live, type: string, data: Record<string, unknown>): void
}

/** The providers a node can use, its model's first. */
export function providersOf(config: FlowsConfig, node: Talker): string[] {
  const models = [node.model ?? config.providers[node.provider]?.model, ...node.fallback_models]
  return [...new Set(models.map((model) => providerOf(model, node.provider)))]
}

/** True when the attempt must not start: every provider the node could use is suspended. */
export function holdSuspended(host: GateHost, live: Live, node: FlowNode): boolean {
  if (!asksModel(node)) return false
  const providers = providersOf(host.config(), node)
  if (!providers.every((id) => isSuspended(host.root, id))) return false
  let top = live
  for (let parent = top.fold.run.parent; parent; parent = top.fold.run.parent) {
    const next = host.live(parent.run)
    if (!next) break
    top = next
  }
  const meta = live.fold.nodes[node.id]!
  if (!meta.told?.includes(heldKey("provider", providers[0]))) host.emit(live, "node_held", { node: node.id, visit: live.fold.run.nodes[node.id]!.visit, why: "provider", for: providers[0] })
  const first = claim(host.root, providers[0]!, top.id)
  const why = list(host.root).find((s) => s.provider === providers[0])?.message ?? ""
  const message = `provider ${providers[0]} is suspended: ${why}; see to it, then openflow providers resume ${providers[0]}`
  const pause = (run: Live, data: Record<string, unknown>) => {
    if (!run.fold.paused) host.emit(run, "run_paused", data)
    for (const child of host.children(run.id)) pause(child, { reason: "provider", message, providers })
  }
  pause(top, { reason: "provider", message, providers, ...(first ? { first } : {}) })
  return true
}

/** Resumes the runs that waited for a provider which is no longer suspended. No budget is granted anew. */
export function releaseSuspended(host: GateHost, runs: Iterable<Live>): void {
  for (const live of runs) {
    const pause = live.fold.run.pause
    if (live.fold.paused && pause?.reason === "provider" && !(pause.providers ?? []).every((id) => isSuspended(host.root, id))) host.emit(live, "run_resumed", {})
  }
}
