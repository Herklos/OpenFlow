// What a day will cost: from what is usually spent from this time on, and from what is still to come.
import assert from "node:assert/strict"
import { join } from "node:path"
import { test } from "node:test"
import { recordSpent } from "../../../src/flow/limits/spent.ts"
import { limitTable, overLine, overRows } from "../../../src/flow/limits/table.ts"
import { acquireLock } from "../../../src/lock.ts"
import { agent, finished, project, send, start, until, type Reply } from "../run/helpers.ts"

const FLOW = `version: 1\nnodes: { a: ${agent("model: xai/grok")} }\n`
const CONFIG = "timezone: UTC\nlimits: { day_cost_usd: 5 }\n"

async function setup(flows: Record<string, string> = { x: FLOW }, config = CONFIG) {
  const p = project(flows, config)
  let cost = 1
  p.fake.script = () => ({ text: "ok", usage: { cost_usd: cost } }) as Reply
  const engine = await p.engine()
  const run = async (at: string, spend: number, flow = "x") => {
    p.clock.time = Date.parse(at)
    cost = spend
    const done = await finished(engine, await start(engine, flow))
    assert.equal(done.status, "succeeded")
  }
  const table = (at: string) => limitTable(p.root, () => new Date(at))
  const row = (at: string, level = "all", name = "") => table(at).rows.find((r) => r.level === level && r.name === name)!
  return { ...p, engine, run, table, row }
}

test("the usual rest of the day, from three days with a run on; other days do not pull it down", async () => {
  const p = await setup()
  await p.run("2026-03-02T15:00:00Z", 2)
  await p.run("2026-03-05T15:00:00Z", 4)
  assert.equal(p.row("2026-03-10T12:00:00Z").forecast_usd, undefined, "two days say nothing")
  await p.run("2026-03-07T09:00:00Z", 9)
  // On the third day all was spent before noon: nothing is left of it, and it counts.
  assert.equal(p.row("2026-03-10T12:00:00Z").forecast_usd, 2)
  await p.run("2026-03-10T08:00:00Z", 0.5)
  assert.equal(p.row("2026-03-10T12:00:00Z").forecast_usd, 2.5)
  assert.equal(p.row("2026-03-10T12:00:00Z", "flow", "x").forecast_usd, 2.5)
  assert.equal(p.row("2026-03-10T12:00:00Z", "provider", "xai").forecast_usd, 2.5)
  // Over a fortnight old, it is not usual any more.
  assert.equal(p.row("2026-03-20T12:00:00Z").forecast_usd, undefined)
  assert.deepEqual(overRows(p.table("2026-03-10T12:00:00Z").rows), [])
})

test("the time of day is the one of the clock, also across a change of it", async () => {
  const p = await setup({ x: FLOW }, "timezone: Europe/Paris\nlimits: { day_cost_usd: 5 }\n")
  // Paris goes to summer time on 29 March 2026: 12:00 is 11:00Z before it and 10:00Z after it.
  await p.run("2026-03-26T11:30:00Z", 3)
  await p.run("2026-03-27T10:30:00Z", 3)
  await p.run("2026-03-28T11:30:00Z", 3)
  assert.equal(p.row("2026-03-30T10:00:00Z").forecast_usd, 2, "11:30 is before 12:00 there, the two others after")
})

test("what evaluations spent is usual too", async () => {
  const p = await setup()
  for (const day of ["02", "03", "04"]) recordSpent(p.root, { flows: ["x"], node: "eval", adapter: "fake", model: "xai/grok", cost: 3, ts: `2026-03-${day}T18:00:00Z` })
  const row = p.row("2026-03-05T12:00:00Z")
  assert.equal(row.forecast_usd, 3)
})

test("runs at work and schedules still to fire count at what a run usually costs, and only with a host", async (t) => {
  const scheduled = `version: 1\ntriggers: [{ type: schedule, cron: "0 18 * * *" }, { type: schedule, every: 4h }]\nnodes: { a: ${agent("model: xai/grok")} }\n`
  const p = await setup({ x: scheduled, y: FLOW }, "timezone: UTC\nlimits: { day_cost_usd: 10 }\n")
  for (const at of ["2026-03-20T10:00:00Z", "2026-03-20T10:01:00Z", "2026-03-20T10:02:00Z"]) await p.run(at, 2)
  const now = "2026-03-20T12:00:00Z"
  assert.equal(p.row(now).forecast_usd, undefined, "no host: nothing fires")
  const lock = acquireLock(join(p.root, ".flows"))
  t.after(() => lock.release())
  // 18:00, and every 4 hours from 16:00 and 20:00, at 2 dollars each.
  assert.equal(p.row(now).forecast_usd, 6 + 2 * 3)
  assert.equal(p.row(now, "flow", "x").forecast_usd, 6 + 2 * 3)
  assert.equal(p.row(now, "flow", "y").forecast_usd, undefined, "it has no run to judge by")
  const [over] = overRows(p.table(now).rows)
  assert.equal(overLine(over!), "everything may pass its cap of $10.00: about $12.00 by midnight")
  assert.equal(overLine({ ...over!, spent: 10 }), "everything has reached its cap of $10.00")

  p.fake.script = () => "hang"
  p.clock.time = Date.parse(now)
  const id = await start(p.engine, "x")
  await until(() => p.fake.held.length === 1)
  assert.equal(p.row(now).forecast_usd, 6 + 2 * 4)
  await send(p.engine, { type: "cancel", run: id })
  await p.engine.idle(id)
  assert.equal(p.row(now).forecast_usd, 6 + 2 * 3)
})

test("a flow that costs nothing gives no forecast", async (t) => {
  const p = await setup()
  const lock = acquireLock(join(p.root, ".flows"))
  t.after(() => lock.release())
  for (const day of ["02", "03", "04"]) await p.run(`2026-03-${day}T18:00:00Z`, 0)
  assert.ok(p.table("2026-03-05T12:00:00Z").rows.every((r) => r.forecast_usd === undefined))
})
