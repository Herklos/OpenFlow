// What each level of the caps will have spent by midnight, beyond what it has spent: the larger of what is usually
// spent from this time of day on, and what the runs at work and the schedules still to come usually cost.
import { join } from "node:path"
import { readLock } from "../../lock.ts"
import type { Catalog } from "../catalog/types.ts"
import { firesBefore } from "../host/triggers/upcoming.ts"
import { readRun } from "../run/read.ts"
import { COST_DAYS, COST_RUNS } from "../stats/cost.ts"
import { DAY_MS, percentile } from "../stats/compute.ts"
import { configZone, dayStart, instantOf, wallOf } from "../time/zone.ts"
import type { FlowsConfig, LoadedFlow } from "../types.ts"
import type { Caps } from "./caps.ts"
import { pastRuns, type PastRun } from "./history.ts"
import type { Entry } from "./ledger.ts"
import { counts, keyOf, type LevelKind } from "./levels.ts"
import { providerOf } from "./price.ts"
import { spentSince } from "./spent.ts"

const USUAL_DAYS = 14
/** Days with a run on that an average needs. */
const ENOUGH_DAYS = 3

export type At = { kind: LevelKind; name: string }
type World = { root: string; config: FlowsConfig; catalog?: Catalog; caps: Caps; flows: LoadedFlow[]; now: Date }

const sum = (entries: Entry[]) => entries.reduce((total, e) => total + (e.cost ?? 0), 0)

/** By `keyOf`. A level with nothing to go on is not in the map: no forecast rests on nothing. */
export function stillToCome(world: World, levels: At[]): Map<string, number> {
  const { root, config, caps, now } = world
  const zone = configZone()
  const runs = pastRuns(root, new Date(now.getTime() - (COST_DAYS + 1) * DAY_MS).toISOString())
  const at = (level: At, entries: Entry[]) => entries.filter((e) => counts(caps, level, { flows: e.flows, provider: providerOf(config, e.adapter, e.model) }))

  // The days before today, each from its start and from this time of its clock.
  const clock = wallOf(now, zone)
  const days = Array.from({ length: USUAL_DAYS }, (_, i) => {
    const start = dayStart(now, zone, -i - 1)
    const { y, m, d } = wallOf(start, zone)
    return { start: start.toISOString(), from: instantOf({ ...clock, y, m, d }, zone).toISOString(), end: dayStart(now, zone, -i).toISOString() }
  })
  const earlier = [...runs.flatMap((r) => r.entries), ...spentSince(root, days.at(-1)!.start)]
  const usually = (level: At): number | undefined => {
    const own = at(level, earlier)
    const ran = days.map((day) => ({ day, entries: own.filter((e) => e.ts! >= day.start && e.ts! < day.end) })).filter((d) => d.entries.length)
    // Days on which nothing ran, such as those without a host, do not pull the average down.
    if (ran.length < ENOUGH_DAYS || !ran.some((d) => sum(d.entries) > 0)) return
    return ran.reduce((total, d) => total + sum(d.entries.filter((e) => e.ts! >= d.day.from)), 0) / ran.length
  }

  const coming = comingRuns(world, runs)
  const out = new Map<string, number>()
  for (const level of levels) {
    const planned = coming.map(({ samples, times, spent }) => {
      if (!samples) return
      const costs = samples.map((tree) => sum(at(level, tree)))
      if (!costs.some((c) => c > 0)) return
      return Math.max(0, percentile(costs, 0.5)! * times - sum(at(level, spent)))
    }).filter((v): v is number => v !== undefined)
    const known = [usually(level), planned.length ? planned.reduce((a, b) => a + b, 0) : undefined].filter((v): v is number => v !== undefined)
    if (known.length) out.set(keyOf(level.kind, level.name), Math.max(...known))
  }
  return out
}

/** `samples`: what each succeeded run of the flow spent, subflows included. `spent`: what a run at work has already. */
type Coming = { samples?: Entry[][]; times: number; spent: Entry[] }

/** Without a host nothing is at work and no schedule fires. */
function comingRuns({ root, flows, now }: World, runs: PastRun[]): Coming[] {
  try { if (!readLock(join(root, ".flows"))) return [] } catch { return [] }
  const children = new Map<string, PastRun[]>()
  for (const run of runs) if (run.parent) children.set(run.parent, [...(children.get(run.parent) ?? []), run])
  const tree = (run: PastRun): Entry[] => [...run.entries, ...(children.get(run.id) ?? []).flatMap(tree)]
  const since = new Date(now.getTime() - COST_DAYS * DAY_MS).toISOString()
  const done = new Map<string, Entry[][]>()
  for (const run of runs) {
    if (run.parent || run.status !== "succeeded" || run.ended! < since) continue
    done.set(run.flow, [...(done.get(run.flow) ?? []), tree(run)])
  }
  const samples = (flow: string) => ((done.get(flow)?.length ?? 0) >= COST_RUNS ? done.get(flow) : undefined)
  const working = runs.filter((r) => {
    if (r.parent || r.status) return false
    // A run that waits for a person or is paused may well spend on another day.
    const status = readRun(root, r.id)?.status
    return status === "running" || status === "queued"
  })
  return [
    ...working.map((r) => ({ samples: samples(r.flow), times: 1, spent: tree(r) })),
    ...[...firesBefore(root, flows, now, dayStart(now, configZone(), 1))].map(([flow, times]) => ({ samples: samples(flow), times, spent: [] })),
  ]
}
