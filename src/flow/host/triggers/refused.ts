// Starts that were refused, because a chain of triggers went on too long or a trigger gave what the flow does not take:
// work that would otherwise stop with nobody told.
// .flows/state/refused.json keeps them for `openflow needs`, `status` and the page.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { readRun, runIds } from "../../run/read.ts"
import type { InputSpec, Json } from "../../types.ts"
import type { RefusedStart } from "../../web/contract.ts"
import { stateFile } from "../state.ts"

const KEEP = 50
const KEEP_MS = 7 * 86_400_000
type State = { starts: RefusedStart[] }

const same = (a: RefusedStart, b: RefusedStart) => a.flow === b.flow && isDeepStrictEqual(a.inputs, b.inputs)

export function keepRefused(root: string, start: RefusedStart) {
  // Read again each time: two watches write it.
  const state = stateFile<State>(root, "refused.json", { starts: [] })
  state.data.starts = [start, ...state.data.starts.filter((one) => !same(one, start) && one.at > new Date(Date.parse(start.at) - KEEP_MS).toISOString())].slice(0, KEEP)
  state.save()
}

/** Those of a flow, or the one of a time, are not wanted: how many went. */
export function leaveRefused(root: string, flow: string, at?: string): number {
  const state = stateFile<State>(root, "refused.json", { starts: [] })
  const before = state.data.starts.length
  state.data.starts = state.data.starts.filter((one) => one.flow !== flow || (at !== undefined && one.at !== at))
  if (state.data.starts.length < before) state.save()
  return before - state.data.starts.length
}

/** `r-20261231-090000-…` as the start of an ISO time, so that older runs are not read. */
const second = (id: string) => id.replace(/^r-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-.*$/, "$1-$2-$3T$4:$5:$6")

/** A command leaves out what is null. */
const given = (one: RefusedStart, inputs: Record<string, Json>) => Object.entries(one.inputs).every(([name, value]) => isDeepStrictEqual(inputs[name] ?? null, value ?? null))

/** Whether a person starts just what a trigger was refused: it takes what the trigger gave. A name they add themselves, at a `person` input the trigger left out, is not that. */
export const offeredStart = (root: string, flow: string, specs: Record<string, InputSpec>, inputs: Record<string, Json>) =>
  refusedStarts(root).some((one) => one.flow === flow && given(one, inputs) && Object.keys(specs).every((name) => !specs[name]!.person || (inputs[name] ?? "") === (one.inputs[name] ?? "")))

/** The newest first, without those started since: a run of the flow with the same inputs, whoever asked for it. */
export function refusedStarts(root: string, now = Date.now()): RefusedStart[] {
  let starts: RefusedStart[]
  try { starts = (JSON.parse(readFileSync(join(root, ".flows", "state", "refused.json"), "utf8")) as State).starts } catch { return [] }
  starts = starts.filter((one) => now - Date.parse(one.at) < KEEP_MS)
  if (!starts.length) return []
  const oldest = starts.map((one) => one.at).sort()[0]!.slice(0, 19)
  const runs = runIds(root).filter((id) => second(id) >= oldest).flatMap((id) => {
    try { return readRun(root, id) ?? [] } catch { return [] }
  })
  return starts.filter((one) => !runs.some((run) => run.flow === one.flow && run.created_at > one.at && given(one, run.inputs)))
}
