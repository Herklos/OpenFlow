// The runs of a case with `follow`: what the triggers of the named flows start, as a host would, on the same journals and
// records. It looks when nothing moves any more, where a host looks every second.
import { loadFlows } from "../def/index.ts"
import { refusedOnPurpose, type Engine } from "../run/index.ts"
import { createRecordWatch } from "../host/triggers/record.ts"
import { triggeredId } from "../host/flow-trigger.ts"
import { createWatch } from "../host/watch.ts"
import type { FlowsConfig, Gesture, Json, LoadedFlow, Trigger } from "../types.ts"
import type { Case } from "./file.ts"

/** The triggers one run can pull for another. Clocks, services and files of the outside do not act in a test. */
export const handsOn = (trigger: Trigger) => trigger.type === "flow" || trigger.type === "record"

export type Started = { flow: string; run: string }

type Firing = { flow: string; inputs: Record<string, Json>; run: string; trigger: string }

export function createFollower(root: string, config: FlowsConfig, engine: Engine, names: string[], now: () => Date) {
  const flows = loadFlows(root, config).filter((f) => f.def && names.includes(f.name))
    .map((f): LoadedFlow => ({ ...f, def: { ...f.def!, triggers: f.def!.triggers.filter(handsOn) } }))
  const started: Started[] = []
  const lost: string[] = []
  const log = (line: string) => void lost.push(line)
  const runs = createWatch(root, log)
  const records = createRecordWatch(root, log)
  const start = async (firing: Firing) => {
    // Before the start: the steps of the run are looked up by it.
    started.push({ flow: firing.flow, run: firing.run })
    const result = await engine.apply({ type: "start", ...firing } as unknown as Gesture)
    if (result.ok) return result
    started.pop()
    // As on a host: a flow that asks to skip a second run loses nothing.
    return refusedOnPurpose(result.error) ? { ok: true as const } : result
  }
  runs.see(flows, now())
  records.see(flows, now())
  return {
    /** The runs in the order they were started. */
    started,
    /** What a trigger wanted to start and could not: work that stops with nobody told. */
    lost,
    /** The first run gets an id like any other, since a chain is read from the ids that records carry. */
    firstId: () => triggeredId(now().toISOString(), "test"),
    /** Whether something was started. */
    async look(): Promise<boolean> {
      const before = started.length
      await runs.fire(flows, now(), start)
      await records.fire(flows, now(), start)
      return started.length > before
    },
  }
}

/** The steps of the nth run of a flow. A list has one set for each run after another, and the last set goes for those after it. */
export function stepsOf(test: Case, own: string, started: Started[], run: string): Case["nodes"] {
  const at = started.findIndex((one) => one.run === run)
  if (at < 0) return test.nodes
  const { flow } = started[at]!
  const nth = started.slice(0, at).filter((one) => one.flow === flow).length
  if (flow === own && nth === 0) return test.nodes
  const sets = test.flows?.[flow]
  if (!sets?.length) return flow === own ? test.nodes : {}
  return sets[Math.min(flow === own ? nth - 1 : nth, sets.length - 1)]!
}
