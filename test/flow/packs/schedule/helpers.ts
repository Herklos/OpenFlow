// A real host over installed packs, for tests of flows that ask people on a schedule.
import assert from "node:assert/strict"
import type { TestContext } from "node:test"
import { startHost } from "../../../../src/flow/host/index.ts"
import { applyRecord } from "../../../../src/flow/records/gesture.ts"
import { listRecords } from "../../../../src/flow/records/store.ts"
import { listRuns, readNeeds } from "../../../../src/flow/run/index.ts"
import type { Json } from "../../../../src/flow/types.ts"
import { project } from "../helpers.ts"

export type Values = { title?: string; status?: string; body?: string; fields?: Record<string, Json> }

/** A real host over installed packs, with a clock the test sets: schedules fire when it reaches their time. */
export async function schedule(t: TestContext, packs: string[], start: string) {
  const p = project(t)
  const [first, ...more] = packs
  for (const args of [["init", "--pack", first!, "--provider", "mock"], ...more.map((name) => ["add", name, "--yes"])]) {
    const done = await p.start(...args)
    assert.equal(done.code, 0, done.out + done.err)
  }
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml").replace(/^timezone:.*\n/m, "")}\ntimezone: UTC\n`)
  const root = p.dir
  let clock = new Date(start)
  const host = await startHost({ root, now: () => clock, log: () => {} })
  t.after(() => host.close())

  const apply = (values: Record<string, unknown>) => {
    const done = applyRecord(root, { type: "record", ...values } as Parameters<typeof applyRecord>[1], clock)
    assert.ok(done.ok, JSON.stringify(done))
    return done
  }
  const fired = (flow: string): { last: string; run?: string } | undefined => {
    try { return Object.entries(JSON.parse(p.read(".flows/state/triggers.json")) as Record<string, { last: string; run?: string }>).find(([key]) => key.startsWith(`${flow}#`))?.[1] } catch { return }
  }
  const until = async (what: () => unknown, name: string) => {
    for (const end = Date.now() + 15_000; !what(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, `timed out waiting for ${name}`)
  }
  return {
    root, host, until,
    known: (flows: string[]) => until(() => flows.every(fired), "the schedules to be seen"),
    create: (kind: string, values: Values) => apply({ action: "create", kind, ...values }),
    update: (kind: string, id: string, values: Values) => apply({ action: "update", kind, id, ...values }),
    get: (kind: string, id: string) => listRecords(root, kind).records.find((one) => one.id === id)!,
    /** Sets the clock, and waits for nothing. */
    set: (time: string) => { clock = new Date(time) },
    /** Sets the clock, and waits until each flow has started a new run and it is at rest. */
    at: async (time: string, flows: string[]) => {
      const before = new Map(flows.map((flow) => [flow, fired(flow)?.run]))
      clock = new Date(time)
      for (const flow of flows) {
        await until(() => fired(flow)?.run && fired(flow)!.run !== before.get(flow), `${flow} to start at ${time}`)
        const run = fired(flow)!.run!
        await until(() => host.engine.get(run), run)
        await host.engine.idle(run)
      }
    },
    /** How often `flow` was started by another one for `value`, its first input. */
    starts: (flow: string, value?: string) => listRuns(root).filter((run) => run.flow === flow && run.trigger === "parent" && (value === undefined || Object.values(run.inputs)[0] === value)).length,
    needs: () => readNeeds(root),
    /** What each open question says. */
    says: () => readNeeds(root).map((need) => host.engine.get(need.run)!.nodes[need.node]!.request!.prompt!),
    answer: async (flow: string, value: string | undefined, choice: string, fields: Record<string, Json> = {}) => {
      const need = readNeeds(root).find((one) => {
        const run = host.engine.get(one.run)!
        return run.flow === flow && (value === undefined || Object.values(run.inputs)[0] === value)
      })
      assert.ok(need, `${flow} asks about ${value}`)
      const done = await host.engine.apply({ type: "decide", run: need.run, node: need.node, choice, fields })
      assert.ok(done.ok, JSON.stringify(done))
      await host.engine.idle(need.run)
    },
  }
}
