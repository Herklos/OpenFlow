// Trades and offices: an open question holds back no later one, and is not asked twice.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../../src/flow/host/index.ts"
import { applyRecord } from "../../../../src/flow/records/gesture.ts"
import { listRecords } from "../../../../src/flow/records/store.ts"
import { listRuns, readNeeds } from "../../../../src/flow/run/index.ts"
import type { Json } from "../../../../src/flow/types.ts"
import { project } from "../helpers.ts"

type Values = { title?: string; status?: string; fields?: Record<string, Json> }

const ENDED = new Set(["succeeded", "failed", "cancelled"])

/** Installs `packs`; the clock stands at `start` until `at` moves it. The time zone is UTC. */
async function scheduled(t: TestContext, packs: string[], start: string) {
  const p = project(t)
  const [first, ...others] = packs
  for (const args of [["init", "--pack", first!, "--provider", "mock"], ...others.map((name) => ["add", name, "--yes"])]) {
    const done = await p.start(...args)
    assert.equal(done.code, 0, done.out + done.err)
  }
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml").replace(/^timezone:.*\n/m, "")}\ntimezone: UTC\n`)
  const root = p.dir
  let clock = new Date(start)
  const host = await startHost({ root, now: () => clock, log: () => {} })
  t.after(() => host.close())

  type Fired = { last: string; run?: string }
  const fired = (flow: string): Fired | undefined => {
    try { return Object.entries(JSON.parse(p.read(".flows/state/triggers.json")) as Record<string, Fired>).find(([key]) => key.startsWith(`${flow}#`))?.[1] } catch { return }
  }
  const until = async (what: () => unknown, name: string) => {
    for (const end = Date.now() + 20_000; !what(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, `timed out waiting for ${name}`)
  }
  const idle = async () => {
    for (const run of listRuns(root)) if (!ENDED.has(run.status) && host.engine.get(run.id)) await host.engine.idle(run.id)
  }
  /** The open questions that name `text`, asked by `flow` or by a flow it called. */
  const open = (text: string, flow: string) => readNeeds(root).filter((need) => {
    const run = host.engine.get(need.run)!
    return (run.flow === flow || (run.parent && host.engine.get(run.parent.run)?.flow === flow)) && JSON.stringify(need.request).includes(text)
  })
  return {
    ...p,
    /** Waits until the host has seen the schedule of each flow. */
    seen: (flows: string[]) => until(() => flows.every((flow) => fired(flow)), "the first look at the schedules"),
    /** Sets the clock. Each of `flows` has to start a run at that time; they are at rest when this returns. */
    at: async (time: string, flows: string[]) => {
      const before = new Map(flows.map((flow) => [flow, fired(flow)?.run]))
      clock = new Date(time)
      for (const flow of flows) {
        await until(() => fired(flow)?.last === clock.toISOString(), `${flow} at ${time}`)
        const run = fired(flow)!.run
        assert.ok(run && run !== before.get(flow), `${flow} starts at ${time}`)
        await until(() => host.engine.get(run), run)
      }
      await idle()
    },
    record: (action: "create" | "update", kind: string, values: Values & { id?: string }) => {
      const done = applyRecord(root, { type: "record", action, kind, ...values }, clock)
      assert.ok(done.ok, JSON.stringify(done))
    },
    read: (kind: string, title: string) => listRecords(root, kind).records.find((one) => one.title === title)!,
    asked: (text: string, flow: string) => open(text, flow).length,
    /** Answers the oldest of them. */
    answer: async (text: string, flow: string, choice: string, fields: Record<string, Json> = {}) => {
      const [need] = open(text, flow)
      assert.ok(need, `a question names ${text}`)
      const done = await host.engine.apply({ type: "decide", run: need.run, node: need.node, choice, fields })
      assert.ok(done.ok, JSON.stringify(done))
      await idle()
    },
    failed: () => listRuns(root).filter((run) => run.status === "failed").map((run) => run.flow),
  }
}

type Thing = Values & { title: string }
type Row = {
  flow: string
  /** When it starts on a Monday. Without it, it starts whenever its `every` has passed. */
  time?: string
  kind: string
  /** Due on 1 March 2027. */
  first: Thing
  /** Due by 8 March. */
  next: Thing
  /** The answer that changes nothing, and how often `first` is asked about again on 15 March. */
  leave: string
  again: number
}

const ROWS: Row[] = [
  { flow: "restaurant-order", time: "07:00", kind: "kitchen-stock", first: { title: "Flour", fields: { quantity: 1, lowest: 5, supplier: "Mill" } }, next: { title: "Eggs", fields: { quantity: 1, lowest: 5, supplier: "Farm" } }, leave: "later", again: 1 },
  { flow: "restaurant-order", time: "07:00", kind: "kitchen-stock", first: { title: "Rice", status: "on-order", fields: { ordered_on: "2027-02-26" } }, next: { title: "Oil", status: "on-order", fields: { ordered_on: "2027-03-05" } }, leave: "later", again: 1 },
  { flow: "garage-day", time: "07:30", kind: "garage-part", first: { title: "Pads", fields: { quantity: 2 } }, next: { title: "Clip", fields: { quantity: 1 } }, leave: "later", again: 1 },
  { flow: "garage-day", time: "07:30", kind: "vehicle-date", first: { title: "Van", status: "booked", fields: { due_on: "2027-03-02", booked_on: "2027-03-01" } }, next: { title: "Truck", status: "booked", fields: { due_on: "2027-03-09", booked_on: "2027-03-08" } }, leave: "later", again: 1 },
  { flow: "buildings-checks", time: "08:00", kind: "building-check", first: { title: "Lift", fields: { due_on: "2027-03-01" } }, next: { title: "Boiler", fields: { due_on: "2027-03-05" } }, leave: "later", again: 1 },
  { flow: "property-inspections", time: "08:00", kind: "inspection", first: { title: "Flat 2", fields: { on: "2027-03-01" } }, next: { title: "Flat 3", fields: { on: "2027-03-05" } }, leave: "later", again: 1 },
  { flow: "transport-papers", time: "08:00", kind: "transport-vehicle", first: { title: "Minibus", fields: { seats: 8, inspection_on: "2027-03-20" } }, next: { title: "Coach", fields: { seats: 30, inspection_on: "2027-04-05" } }, leave: "known", again: 0 },
  { flow: "transport-papers", time: "08:00", kind: "transport-driver", first: { title: "Ana Ruiz", fields: { name: "Ana Ruiz", licence_until: "2027-03-20" } }, next: { title: "Bo Lind", fields: { name: "Bo Lind", licence_until: "2027-04-05" } }, leave: "known", again: 0 },
  { flow: "property-rent", time: "09:00", kind: "rent-payment", first: { title: "Rent of March", fields: { amount: 900, due_on: "2027-03-01" } }, next: { title: "Rent of the garage", fields: { amount: 90, due_on: "2027-03-05" } }, leave: "later", again: 1 },
  { flow: "transport-day", time: "16:00", kind: "transport-ride", first: { title: "Ride of Ruth", fields: { pick_up: "a", drop_off: "b", at: "2027-03-02T09:00", until: "2027-03-02T10:00" } }, next: { title: "Ride of Karl", fields: { pick_up: "a", drop_off: "b", at: "2027-03-09T09:00", until: "2027-03-09T10:00" } }, leave: "seen", again: 0 },
  { flow: "capa-follow-up", kind: "corrective-action", first: { title: "New limit", fields: { due_on: "2027-03-01" } }, next: { title: "New gauge", fields: { due_on: "2027-03-08" } }, leave: "open", again: 1 },
  { flow: "capa-follow-up", kind: "corrective-action", first: { title: "Old jig", status: "done", fields: { check_on: "2027-03-01" } }, next: { title: "Old saw", status: "done", fields: { check_on: "2027-03-08" } }, leave: "later", again: 1 },
  { flow: "ticket-escalate", kind: "ticket", first: { title: "No heating", fields: { reply_by: "2027-03-01T10:00" } }, next: { title: "No water", fields: { reply_by: "2027-03-08T10:00" } }, leave: "seen", again: 0 },
]
/** What a prompt says: a date of a vehicle is named by its id, everything else by its title. */
const named = (row: Row, thing: Thing) => row.kind !== "vehicle-date" ? thing.title : thing === row.first ? "VDUE-1 " : "VDUE-2 "

test("by the schedule: with a question open, what is new is asked about, and the open one is not asked twice", { timeout: 120_000 }, async (t) => {
  const p = await scheduled(t, ["restaurant", "garage", "buildings", "property", "transport", "quality", "support"], "2027-02-28T06:00:00Z")
  const flows = [...new Set(ROWS.map((row) => row.flow))]
  const times = [...new Set(ROWS.flatMap((row) => row.time ?? []))]
  const monday = async (day: string) => {
    for (const time of times) await p.at(`${day}T${time}:00Z`, flows.filter((flow) => ROWS.some((row) => row.flow === flow && row.time === time)))
  }
  const counts = (pick: (row: Row) => Thing) => ROWS.map((row) => `${row.flow} ${pick(row).title}: ${p.asked(named(row, pick(row)), row.flow)}`)
  const wanted = (pick: (row: Row) => Thing, count: (row: Row) => number) => ROWS.map((row) => `${row.flow} ${pick(row).title}: ${count(row)}`)
  await p.seen(flows)

  for (const row of ROWS) p.record("create", row.kind, row.first)
  await monday("2027-03-01")
  assert.deepEqual(counts((row) => row.first), wanted((row) => row.first, () => 1))

  for (const row of ROWS) p.record("create", row.kind, row.next)
  p.record("create", "kitchen-stock", { title: "Yeast", fields: { quantity: 0, lowest: 1, supplier: "Mill" } })
  await monday("2027-03-08")
  assert.deepEqual(counts((row) => row.next), wanted((row) => row.next, () => 1), "what is new is asked about")
  assert.deepEqual(counts((row) => row.first), wanted((row) => row.first, () => 1), "what is open is not asked twice")
  assert.equal(p.asked("Yeast", "restaurant-order"), 0, "one open order for each supplier")

  // The customer wrote back, and the ticket is late a second time.
  p.record("update", "ticket", { id: p.read("ticket", "No heating").id, status: "new", fields: { reply_by: "2027-03-15T10:00" } })
  for (const row of ROWS) await p.answer(named(row, row.first), row.flow, row.leave)
  assert.deepEqual(counts((row) => row.first), wanted((row) => row.first, () => 0))
  await monday("2027-03-15")
  assert.deepEqual(counts((row) => row.first), wanted((row) => row.first, (row) => row.flow === "ticket-escalate" ? 1 : row.again), "what was left as it is comes round again")
  assert.deepEqual(counts((row) => row.next), wanted((row) => row.next, () => 1), "beside the ones still open")
  assert.equal(p.asked("Yeast", "restaurant-order"), 1, "it is in the next order")

  // Answers that come late: each goes to its own record, and undoes nothing.
  await p.answer("Bo Lind", "transport-papers", "done", { next: "2032-04-05" })
  assert.deepEqual([p.read("transport-driver", "Ana Ruiz").fields.licence_until, p.read("transport-driver", "Bo Lind").fields.licence_until], ["2027-03-20", "2032-04-05"])
  p.record("update", "rent-payment", { id: p.read("rent-payment", "Rent of the garage").id, status: "waived" })
  await p.answer("Rent of the garage", "property-rent", "paid", { paid_on: "2027-03-06" })
  assert.equal(p.read("rent-payment", "Rent of the garage").status, "waived")
  p.record("update", "kitchen-stock", { id: p.read("kitchen-stock", "Oil").id, status: "stocked", fields: { quantity: 9 } })
  await p.answer("Oil", "restaurant-order", "arrived", { came: 9 })
  assert.equal(p.read("kitchen-stock", "Oil").fields.quantity, 9, "a delivery received by hand is not added twice")
  assert.deepEqual(p.failed(), [])
})

test("a date changed while the question for the old one is open is asked about too, once", { timeout: 60_000 }, async (t) => {
  const p = await scheduled(t, ["buildings"], "2027-02-28T06:00:00Z")
  await p.seen(["buildings-checks"])
  p.record("create", "building-check", { title: "Lift", fields: { due_on: "2027-03-01" } })
  await p.at("2027-03-01T08:00:00Z", ["buildings-checks"])
  p.record("update", "building-check", { id: "BCHK-1", fields: { due_on: "2027-03-02" } })
  await p.at("2027-03-02T08:00:00Z", ["buildings-checks"])
  await p.at("2027-03-08T08:00:00Z", ["buildings-checks"])
  assert.equal(p.asked("Lift", "buildings-checks"), 2)
  await p.answer("Lift", "buildings-checks", "moved", { move_to: "2027-06-01" })
  assert.equal(p.read("building-check", "Lift").fields.due_on, "2027-03-02", "the answer about the old date does not move the new one")
  // No file is there, so the check stays open and is asked about the next time.
  await p.answer("Lift", "buildings-checks", "done", { report: "inbox/nothing.pdf" })
  assert.equal(p.read("building-check", "Lift").status, "due")
  await p.at("2027-03-09T08:00:00Z", ["buildings-checks"])
  assert.equal(p.asked("Lift", "buildings-checks"), 1)
})
