// `type: record` triggers: a run when a record is made, changes, or comes to fit `when`. .flows/state/record-triggers.json
// holds how each record was last seen, and what still has to be started.
import { evaluate } from "../../def/index.ts"
import { truthy } from "../../def/expr-eval.ts"
import { atTime } from "../../def/functions/clock.ts"
import { loadKinds } from "../../records/kinds.ts"
import { recordView } from "../../records/query.ts"
import { listRecords } from "../../records/store.ts"
import type { Applied } from "../../run/index.ts"
import type { Json, LoadedFlow, LoadedKind, RecordTrigger, RunState } from "../../types.ts"
import { renderInputs, triggeredId } from "../flow-trigger.ts"
import { stateFile } from "../state.ts"
import { afterWrite, writerOf } from "./chain.ts"
import { keepRefused } from "./refused.ts"

const PER_PASS = 50

export type RecordFiring = { flow: string; inputs: Record<string, Json>; run: string; trigger: "record"; cause?: RunState["cause"] }
/** By record: its hash, or with `becomes` whether `when` held. */
type Seen = { flow: string; records: Record<string, string>; moves: number }
type State = { triggers: Record<string, Seen>; pending: Record<string, RecordFiring> }

function watched(flows: LoadedFlow[]) {
  const out = new Map<string, { flow: string; trigger: RecordTrigger }>()
  for (const flow of flows) {
    for (const trigger of flow.def?.triggers ?? []) {
      if (trigger.type !== "record") continue
      let key = `${flow.name}:${JSON.stringify([trigger.kind, trigger.on, trigger.when])}`
      while (out.has(key)) key += "+"
      out.set(key, { flow: flow.name, trigger })
    }
  }
  return out
}

export function createRecordWatch(root: string, log: (line: string) => void) {
  const state = stateFile<State>(root, "record-triggers.json", { triggers: {}, pending: {} })
  const { triggers, pending } = state.data
  const reported = new Set<string>()
  const once = (line: string) => {
    if (!reported.has(line)) log(line)
    reported.add(line)
  }

  function look(key: string, { flow, trigger }: { flow: string; trigger: RecordTrigger }, kinds: LoadedKind[], now: Date): boolean {
    const first = !triggers[key]
    const seen = triggers[key] ??= { flow, records: {}, moves: 0 }
    const { records } = listRecords(root, trigger.kind, kinds)
    const present = new Set(records.map((r) => r.id))
    let changed = first
    let left = PER_PASS
    for (const id of Object.keys(seen.records)) {
      if (present.has(id)) continue
      delete seen.records[id]
      changed = true
    }
    for (const record of records) {
      // One that is being repaired by hand keeps how it was seen.
      if (record.broken) continue
      const before = Object.hasOwn(seen.records, record.id) ? seen.records[record.id] : undefined
      if (trigger.on !== "becomes" && before === record.hash) continue
      const view = atTime({ record: recordView(record) }, now.toISOString())
      let holds = true
      try { holds = trigger.when === undefined || truthy(evaluate(trigger.when, view)) } catch (e) {
        once(`trigger of ${flow}, ${record.id}: ${(e as Error).message}`)
        continue
      }
      const after = trigger.on === "becomes" ? String(holds) : record.hash
      if (before === after) continue
      const starts = !first && holds && (trigger.on !== "created" || before === undefined)
      if (starts && left-- === 0) return changed
      seen.records[record.id] = after
      changed = true
      if (!starts) continue
      const by = writerOf(root, record)
      // A flow that writes the records it watches would start itself for ever.
      if (trigger.on === "changed" && by?.flow === flow) continue
      const cause = by && afterWrite(root, record, by)
      try {
        const inputs = renderInputs(trigger.inputs, view)
        if (cause && "refused" in cause) {
          log(`trigger of ${flow}: refused for ${record.id}, written by ${by!.id}: ${cause.refused}`)
          keepRefused(root, { flow, inputs, why: cause.refused, at: now.toISOString(), after: by!.id, record: record.id })
          continue
        }
        const run = triggeredId(now.toISOString(), key, record.id, ++seen.moves)
        pending[run] = { flow, inputs, run, trigger: "record", ...(cause ? { cause } : {}) }
      } catch (e) {
        log(`trigger of ${flow}, ${record.id}: ${(e as Error).message}`)
      }
    }
    return changed
  }

  /** What is to be started goes on disk in one write with how its record was seen. Starts nothing. */
  function see(flows: LoadedFlow[], now: Date) {
    const found = watched(flows)
    let changed = false
    // A flow that does not load keeps its entries: it is probably being edited.
    const valid = new Set(flows.filter((f) => f.def).map((f) => f.name))
    for (const [key, seen] of Object.entries(triggers)) {
      if (!valid.has(seen.flow) || found.has(key)) continue
      delete triggers[key]
      changed = true
    }
    const kinds = found.size ? loadKinds(root) : []
    for (const [key, one] of found) {
      if (!kinds.some((k) => k.name === one.trigger.kind && k.def)) continue
      try { if (look(key, one, kinds, now)) changed = true } catch (e) { once(`trigger of ${one.flow}: ${(e as Error).message}`) }
    }
    if (changed) state.save()
  }

  async function fire(flows: LoadedFlow[], now: Date, start: (firing: RecordFiring) => Promise<Applied>): Promise<number> {
    see(flows, now)
    let fired = 0
    for (const [run, firing] of Object.entries(pending)) {
      let result: Applied
      try { result = await start(firing) } catch (e) { result = { ok: false, error: "engine_error", message: (e as Error).message } }
      if (!result.ok && result.error === "closed") break
      if (!result.ok) log(`trigger of ${firing.flow}: ${result.message}`)
      else fired++
      delete pending[run]
      state.save()
    }
    return fired
  }

  return { see, fire }
}
