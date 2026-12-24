// Lists draw strips, which need each flow's graph and each run's states. They are fetched here, a few at a
// time, and kept: a finished run does not change until it is retried.
import { useEffect, useState } from "react"
import type { FlowDef, RunState } from "../../../../src/flow/types.ts"
import type { FlowPayload, FlowsPayload, RunPayload, RunSummary } from "../../../../src/flow/web/contract.ts"
import { useResource } from "./use-resource.ts"
import { isLive } from "../model/status.ts"
import { flowsKey, runKey } from "../model/stream.ts"
import { useFlow } from "./live.tsx"

type Want = { id: string; path: string; key: string }
type Kept = { key: string; value: unknown }

const kept = new Map<string, Kept>()
const pending = new Map<string, Promise<void>>()
const queue: (() => void)[] = []
const AT_ONCE = 4
let running = 0

const next = () => {
  while (running < AT_ONCE && queue.length) { running++; queue.shift()!() }
}

function load(path: string, key: string, get: () => Promise<unknown>): Promise<void> {
  const id = `${path} ${key}`
  const already = pending.get(id)
  if (already) return already
  const job = new Promise<void>((done) => {
    queue.push(() => {
      get()
        .then((value) => { kept.set(path, { key, value }) }, () => { /* the row is drawn without its strip */ })
        .finally(() => { running--; pending.delete(id); done(); next() })
    })
  })
  pending.set(id, job)
  next()
  return job
}

function useKept<T, R>(wants: Want[], pick: (body: T) => R): Record<string, R> {
  const { client } = useFlow()
  const [, setTick] = useState(0)
  const all = wants.map((w) => `${w.path} ${w.key}`).join("\n")
  useEffect(() => {
    let stopped = false
    for (const want of wants) {
      if (kept.get(want.path)?.key === want.key) continue
      void load(want.path, want.key, () => client.get<T>(want.path)).then(() => { if (!stopped) setTick((n) => n + 1) })
    }
    return () => { stopped = true }
  }, [client, all])
  const out: Record<string, R> = {}
  for (const want of wants) {
    const found = kept.get(want.path)
    if (found) out[want.id] = pick(found.value as T)
  }
  return out
}

/** The titles of the flows that have one, by file name. */
export function useFlowTitles(): Record<string, string | undefined> {
  const { client, live } = useFlow()
  const found = useResource<FlowsPayload>(client, "/flows", flowsKey(live))
  return Object.fromEntries((found.data?.flows ?? []).map((f) => [f.name, f.title]))
}

/** The definitions of the named flows, by name. */
export function useFlowDefs(names: string[]): Record<string, FlowDef | undefined> {
  const { live } = useFlow()
  const key = `${live.all}.${live.flows}`
  return useKept<FlowPayload, FlowDef | undefined>(names.map((name) => ({ id: name, path: `/flows/${encodeURIComponent(name)}`, key })), (body) => body.flow.def)
}

/** The full state of the listed runs, by id. */
export function useRunStates(runs: (RunSummary | string)[]): Record<string, RunState> {
  const { live } = useFlow()
  const wants = runs.map((run) => {
    const id = typeof run === "string" ? run : run.id
    const still = typeof run !== "string" && !isLive(run.status)
    const key = typeof run === "string" ? runKey(live, id) : still ? `${run.status} ${run.ended_at}` : `${run.status} ${runKey(live, id)}`
    return { id, path: `/runs/${encodeURIComponent(id)}`, key }
  })
  return useKept<RunPayload, RunState>(wants, (body) => body.run)
}
