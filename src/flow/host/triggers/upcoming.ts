// How often each schedule still fires before a moment, as the host would count it.
import { readFileSync } from "node:fs"
import { configZone } from "../../time/zone.ts"
import type { LoadedFlow } from "../../types.ts"
import { nextMatch, parseCron } from "../cron.ts"
import { triggerKey, triggersFile, type Fired } from "../triggers.ts"

/** A schedule of every minute fires this often in a day. */
const MOST = 1500

/** By flow, after `now` and before `until`. A flow with no fire left is not in the map. */
export function firesBefore(root: string, flows: LoadedFlow[], now: Date, until: Date): Map<string, number> {
  let fired: Record<string, Fired> = {}
  try { fired = JSON.parse(readFileSync(triggersFile(root), "utf8")) as Record<string, Fired> } catch { /* none has fired */ }
  const last = new Date(until.getTime() - 1)
  const out = new Map<string, number>()
  for (const flow of flows) {
    for (const [i, trigger] of (flow.def?.triggers ?? []).entries()) {
      if (trigger.type !== "schedule") continue
      let count = 0
      if (trigger.every_ms !== undefined) {
        const since = Date.parse(fired[triggerKey(flow.name, i, trigger)]?.last ?? now.toISOString())
        const first = Math.max(since + trigger.every_ms, now.getTime() + 1)
        if (first <= last.getTime()) count = Math.min(MOST, Math.floor((last.getTime() - first) / trigger.every_ms) + 1)
      } else {
        try {
          const cron = parseCron(trigger.cron!)
          for (let at = nextMatch(cron, now, last, flow.def!.timezone ?? configZone()); at && count < MOST; at = nextMatch(cron, at, last, flow.def!.timezone ?? configZone())) count++
        } catch { continue }
      }
      if (count) out.set(flow.name, (out.get(flow.name) ?? 0) + count)
    }
  }
  return out
}
