// Schedule triggers. The last fire of each one is kept in .flows/state/triggers.json.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { readRun, type Applied } from "../run/index.ts"
import type { Json, LoadedFlow, ScheduleTrigger } from "../types.ts"
import { nextMatch, parseCron } from "./cron.ts"
import { newId } from "./inbox.ts"
import { configZone } from "../time/zone.ts"

/** `earlier`: runs before `run` that had not ended when it was started (`while_waiting: start`). */
export type Fired = { last: string; run?: string; earlier?: string[] }
export type Start = (flow: string, inputs: Record<string, Json>, run: string) => Promise<Applied>

const ENDED = new Set(["succeeded", "failed", "cancelled"])

export const triggerKey = (flow: string, index: number, trigger: ScheduleTrigger) => `${flow}#${index}:${trigger.cron ?? trigger.every_ms}`

export const triggersFile = (root: string) => join(root, ".flows", "state", "triggers.json")

export class Triggers {
  private root: string
  private file: string
  private state: Record<string, Fired>
  private log: (line: string) => void
  private reported = new Set<string>()

  constructor(root: string, log: (line: string) => void) {
    this.root = root
    this.log = log
    this.file = triggersFile(root)
    try { this.state = JSON.parse(readFileSync(this.file, "utf8")) as Record<string, Fired> } catch { this.state = {} }
  }

  private save() {
    mkdirSync(join(this.root, ".flows", "state"), { recursive: true })
    const temp = `${this.file}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(this.state, null, 2))
    renameSync(temp, this.file)
  }

  private due(trigger: ScheduleTrigger, last: Date, now: Date, zone: string | undefined): boolean {
    if (trigger.every_ms !== undefined) return now.getTime() - last.getTime() >= trigger.every_ms
    return !!nextMatch(parseCron(trigger.cron!), last, now, zone)
  }

  private unended(run: string): boolean {
    try {
      const found = readRun(this.root, run)
      return !!found && !ENDED.has(found.status)
    } catch { return false }
  }

  /** A trigger seen for the first time counts from now. A slot missed several times fires once. `waitsForPeople` says so of a run that has not ended. */
  async tick(flows: LoadedFlow[], now: Date, start: Start, waitsForPeople: (run: string) => boolean = () => false): Promise<void> {
    for (const flow of flows) {
      for (const [i, trigger] of (flow.def?.triggers ?? []).entries()) {
        if (trigger.type !== "schedule") continue
        const key = triggerKey(flow.name, i, trigger)
        try {
          const known = this.state[key]
          if (!known || Date.parse(known.last) > now.getTime()) {
            this.state[key] = { ...known, last: now.toISOString() }
            this.save()
            continue
          }
          if (!this.due(trigger, new Date(known.last), now, flow.def!.timezone ?? configZone())) continue
          const open = [...(known.earlier ?? []), ...(known.run ? [known.run] : [])].filter((id) => this.unended(id))
          const overlap = open.some((id) => trigger.while_waiting !== "start" || !waitsForPeople(id))
          const run = newId(now)
          // Saved first: a crash here loses one firing and never repeats one.
          this.state[key] = { ...(overlap ? known : { run, ...(open.length ? { earlier: open } : {}) }), last: now.toISOString() }
          this.save()
          if (overlap) continue
          const result = await start(flow.name, trigger.inputs, run)
          if (!result.ok) this.log(`trigger of ${flow.name}: ${result.message}`)
        } catch (e) {
          const line = `trigger of ${flow.name}: ${(e as Error).message}`
          if (!this.reported.has(line)) this.log(line)
          this.reported.add(line)
        }
      }
    }
  }
}
