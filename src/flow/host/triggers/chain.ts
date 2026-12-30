// How far a chain of triggers has come. It must end when flows set each other off for ever, and may go on while the work
// moves to other records: a run that finishes one task and makes the next one ready is not a loop.
import { readRun } from "../../run/index.ts"
import type { StoredRecord } from "../../records/store.ts"
import type { RunState } from "../../types.ts"

export const MAX_DEPTH = 8
/** The records of one chain are carried by each of its runs, so there is an end to them too. */
export const MAX_RECORDS = 200

const RUN_ID = /^r-\d{8}-\d{6}-[0-9a-f]+$/
type Cause = NonNullable<RunState["cause"]>

function runOf(root: string, id: string | undefined): RunState | undefined {
  if (!id || !RUN_ID.test(id)) return
  try { return readRun(root, id) } catch { return }
}

/** A called run belongs to the chain of the run that called it. */
function top(root: string, run: RunState): RunState {
  let at = run
  for (let n = 0; at.parent && n < 50; n++) {
    const above = runOf(root, at.parent.run)
    if (!above) break
    at = above
  }
  return at
}

/** The run a chain began with. The second run of a chain names it as `run`, as every run of an earlier version did. */
export const chainOf = (run: RunState): string => run.cause?.root ?? run.cause?.run ?? run.id

const named = (run: RunState, chain: string) => ({ run: run.id, ...(chain === run.id ? {} : { root: chain }) })

/** After a run that ended: one deeper each time. */
export function afterRun(run: RunState): Cause | { refused: string } {
  const depth = (run.cause?.depth ?? 0) + 1
  if (depth > MAX_DEPTH) return { refused: `more than ${MAX_DEPTH} triggers in a chain` }
  return { ...named(run, chainOf(run)), depth, ...(run.cause?.records ? { records: run.cause.records } : {}) }
}

/** The run that wrote the record last, when a run did. */
export const writerOf = (root: string, record: StoredRecord): RunState | undefined => runOf(root, record.updated_by)

/**
 * After a run wrote a record: how often the chain up to here was started for this same record. A record that the chain made
 * itself is at least one deeper than the run that made it, or flows that keep making records would never stop.
 */
export function afterWrite(root: string, record: StoredRecord, by: RunState): Cause | { refused: string } {
  const above = top(root, by)
  const chain = chainOf(above)
  const records = [...above.cause?.records ?? [], record.id]
  const again = records.filter((id) => id === record.id).length
  const maker = runOf(root, record.source?.run)
  const madeBy = maker && top(root, maker)
  const depth = Math.max(again, madeBy && chainOf(madeBy) === chain ? (madeBy.cause?.depth ?? 0) + 1 : 0)
  if (depth > MAX_DEPTH) return { refused: `more than ${MAX_DEPTH} triggers in a chain${again > MAX_DEPTH ? " for the same record" : ", each for a record the one before it made"}` }
  if (records.length > MAX_RECORDS) return { refused: `more than ${MAX_RECORDS} triggers in a chain` }
  return { ...named(by, chain), depth, records }
}
