// Flows that ask people on a schedule: an open question holds back no later one, and is not asked twice.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../../src/flow/host/index.ts"
import { applyRecord } from "../../../../src/flow/records/gesture.ts"
import { listRecords } from "../../../../src/flow/records/store.ts"
import { listRuns, readNeeds } from "../../../../src/flow/run/index.ts"
import type { Json } from "../../../../src/flow/types.ts"
import { project } from "../helpers.ts"

type Values = { title?: string; status?: string; body?: string; fields?: Record<string, Json> }

/** A real host over installed packs, with a clock the test sets: schedules fire when it reaches their time. */
async function schedule(t: TestContext, packs: string[], start: string) {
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

type Row = {
  /** The flow with the schedule, the one it asks through, and the day and time of the week it is looked at. */
  flow: string; asks: string; on: string
  kind: string; ids: [string, string]
  /** The first is due from the first week, the second from the next. */
  first: Values; second: Values
  /** The answer that leaves it open. */
  leave: string
  /** What changes while the second question is open, an answer that comes after it, and the fields that must stay. */
  late: { change: Values; choice: string; fields?: Record<string, Json>; keeps: Record<string, Json> }
}
const day = (n: number) => `2027-03-${String(n).padStart(2, "0")}`
const MONDAY = 1, FRIDAY = 5
const rows: Row[] = [
  { flow: "household-chores", asks: "household-chore", on: `${MONDAY} 08:00`, kind: "household-task", ids: ["HTSK-1", "HTSK-2"],
    first: { title: "Bins", fields: { next_on: day(1) } }, second: { title: "Hall", fields: { next_on: day(8) } }, leave: "later",
    late: { change: { fields: { next_on: "2027-05-01" } }, choice: "moved", fields: { move_to: day(30) }, keeps: { next_on: "2027-05-01" } } },
  { flow: "household-due", asks: "household-pay", on: `${MONDAY} 08:00`, kind: "household-bill", ids: ["BILL-1", "BILL-2"],
    first: { title: "Rent", fields: { amount: 5, due_on: day(1) } }, second: { title: "Phone", fields: { amount: 5, due_on: day(13) } }, leave: "later",
    late: { change: { status: "paid", fields: { paid_on: day(9) } }, choice: "disputed", fields: { why: "Twice" }, keeps: { status: "paid", paid_on: day(9) } } },
  { flow: "household-expiry", asks: "household-renew", on: `${MONDAY} 08:00`, kind: "household-document", ids: ["HDOC-1", "HDOC-2"],
    first: { title: "Passport", fields: { expires_on: "2027-04-01" } }, second: { title: "Permit", fields: { expires_on: "2027-05-07" } }, leave: "later",
    late: { change: { fields: { expires_on: "2037-01-01" } }, choice: "valid", fields: { new_expiry: "2028-01-01" }, keeps: { expires_on: "2037-01-01" } } },
  { flow: "personal-weekly-review", asks: "personal-goal", on: `${FRIDAY} 17:00`, kind: "goal", ids: ["GOAL-1", "GOAL-2"],
    first: { title: "Run" }, second: { title: "Learn" }, leave: "keep",
    late: { change: { status: "paused" }, choice: "keep", keeps: { status: "paused" } } },
  { flow: "association-reminders", asks: "association-unpaid", on: `${MONDAY} 09:00`, kind: "association-fee", ids: ["AFEE-1", "AFEE-2"],
    first: { title: "Fee", fields: { due_on: day(1) } }, second: { title: "Fee", fields: { due_on: day(8) } }, leave: "later",
    late: { change: { status: "paid" }, choice: "waived", fields: { reason: "Moved" }, keeps: { status: "paid" } } },
  { flow: "association-week", asks: "association-agenda", on: `${MONDAY} 08:00`, kind: "association-meeting", ids: ["AMTG-1", "AMTG-2"],
    first: { title: "Committee", fields: { on: day(22) } }, second: { title: "Members", fields: { on: day(29) } }, leave: "later",
    late: { change: { body: "1. Accounts" }, choice: "save", fields: { agenda: "Old" }, keeps: { body: "1. Accounts" } } },
  { flow: "association-week", asks: "association-job", on: `${MONDAY} 08:00`, kind: "association-task", ids: ["ATSK-1", "ATSK-2"],
    first: { title: "Book hall", fields: { on: day(8) } }, second: { title: "Print", fields: { on: day(15) } }, leave: "later",
    late: { change: { status: "done" }, choice: "dropped", keeps: { status: "done" } } },
  { flow: "course-sessions", asks: "course-class", on: `${MONDAY} 18:00`, kind: "course-session", ids: ["SESS-1", "SESS-2"],
    first: { title: "French", fields: { on: day(1) } }, second: { title: "Greek", fields: { on: day(8) } }, leave: "later",
    late: { change: { status: "held" }, choice: "cancelled", fields: { reason: "Ill" }, keeps: { status: "held" } } },
  { flow: "library-daily", asks: "library-remind", on: `${MONDAY} 08:00`, kind: "library-loan", ids: ["LOAN-1", "LOAN-3"],
    first: { title: "a", status: "out", fields: { book: "TTL-1", due_on: day(1) } }, second: { title: "c", status: "out", fields: { book: "TTL-1", due_on: day(9) } }, leave: "later",
    late: { change: { status: "returned" }, choice: "renewed", fields: { new_due: "2027-05-01" }, keeps: { status: "returned", due_on: day(9) } } },
  { flow: "library-daily", asks: "library-hold", on: `${MONDAY} 08:00`, kind: "library-loan", ids: ["LOAN-2", "LOAN-4"],
    first: { title: "b", status: "held", fields: { book: "TTL-1", hold_until: "2027-02-27" } }, second: { title: "d", status: "held", fields: { book: "TTL-1", hold_until: day(7) } }, leave: "later",
    late: { change: { status: "out" }, choice: "release", keeps: { status: "out" } } },
  { flow: "vet-reminders", asks: "vet-remind", on: `${MONDAY} 08:00`, kind: "vet-due", ids: ["DUE-1", "DUE-2"],
    first: { title: "Booster", fields: { due_on: day(1) } }, second: { title: "Check", fields: { due_on: day(22) } }, leave: "later",
    late: { change: { status: "done" }, choice: "stopped", keeps: { status: "done" } } },
  { flow: "vet-shelf", asks: "vet-stock-item", on: `${MONDAY} 08:00`, kind: "vet-stock", ids: ["VMED-1", "VMED-2"],
    first: { title: "Drops", fields: { quantity: 1, lowest: 5 } }, second: { title: "Tablets", fields: { quantity: 1, lowest: 5 } }, leave: "later",
    late: { change: { status: "dropped" }, choice: "ordered", keeps: { status: "dropped" } } },
]
const absences = (pupil: string) => [1, 2, 3, 4].map((n) => ({ title: `${pupil} ${n}`, fields: { pupil, on: `2027-02-2${n}` } }))

test("a question open for weeks: what is due later is asked about, the open one not twice, and again after an answer that leaves it", { timeout: 90_000 }, async (t) => {
  const s = await schedule(t, ["household", "personal", "association", "education", "school", "library", "veterinary"], "2027-02-28T06:00:00Z")
  const times = [...new Set([...rows.map((row) => row.on), `${MONDAY} 08:00`])].sort()
  const flowsAt = (on: string) => [...new Set([...rows.filter((row) => row.on === on).map((row) => row.flow), ...(on === `${MONDAY} 08:00` ? ["school-often"] : [])])]
  await s.known(times.flatMap(flowsAt))
  const week = async (n: number) => {
    for (const on of times) {
      const [weekday, time] = on.split(" ")
      await s.at(`${day(Number(weekday) + 7 * (n - 1))}T${time}:00Z`, flowsAt(on))
    }
  }
  const count = (row: Row) => row.ids.map((id) => s.starts(row.asks, id))
  const all = (value: (row: Row) => number[]) => Object.fromEntries(rows.map((row) => [row.asks, value(row)]))
  const counts = () => all(count)

  s.create("library-title", { title: "Emma", fields: { on_shelf: 0 } })
  for (const name of ["Mila", "Jonas"]) s.create("pupil", { title: name, status: "enrolled" })
  // In the order of the ids: the loans of the two library rows take turns.
  for (const row of rows) s.create(row.kind, row.first)
  for (const one of absences("PUPL-1")) s.create("pupil-absence", one)
  s.create("association-task", { title: "Stall", fields: { type: "shift", on: day(22), places: 2 } })
  // The shift took the second id of its kind.
  rows.find((row) => row.asks === "association-job")!.ids[1] = "ATSK-3"

  await week(1)
  assert.deepEqual(counts(), all(() => [1, 0]))
  assert.deepEqual([s.starts("school-often-pupil"), s.starts("association-places")], [1, 1])

  for (const row of rows) s.create(row.kind, row.second)
  for (const one of absences("PUPL-2")) s.create("pupil-absence", one)
  await week(2)
  assert.deepEqual(counts(), all(() => [1, 1]), "what became due is asked about beside the open question")
  assert.deepEqual(["PUPL-1", "PUPL-2"].map((id) => s.starts("school-often-pupil", id)), [1, 1])
  await week(3)
  assert.deepEqual(counts(), all(() => [1, 1]), "by now `find` gives each of them again, and none is asked a second time")
  assert.equal(s.starts("association-places"), 1, "the list of free places neither")
  assert.equal(s.needs().length, 2 * rows.length + 3)

  for (const row of rows) await s.answer(row.asks, row.ids[0], row.leave)
  await s.answer("association-places", undefined, "ok")
  await s.answer("school-often-pupil", "PUPL-1", "seen")
  await week(4)
  assert.deepEqual(counts(), all(() => [2, 1]), "one that was left comes round again, while the other is still open")
  assert.equal(s.starts("association-places"), 2)
  assert.deepEqual(["PUPL-1", "PUPL-2"].map((id) => s.starts("school-often-pupil", id)), [1, 1], "once a month each")

  for (const row of rows) {
    s.update(row.kind, row.ids[1], row.late.change)
    await s.answer(row.asks, row.ids[1], row.late.choice, row.late.fields)
    const now = s.get(row.kind, row.ids[1])
    const has = Object.fromEntries(Object.keys(row.late.keeps).map((key) => [key, key === "status" ? now.status : key === "body" ? now.body : now.fields[key]]))
    assert.deepEqual(has, row.late.keeps, `${row.asks}: a late answer does not undo what changed meanwhile`)
  }
  assert.equal(s.get("library-title", "TTL-1").fields.on_shelf, 0, "a copy that was lent meanwhile does not go back on the shelf")

  // A new month asks about a pupil again, but not beside the question of the month before.
  for (const pupil of ["PUPL-1", "PUPL-2"]) for (const n of [1, 2, 3, 4]) s.create("pupil-absence", { title: "x", fields: { pupil, on: day(20 + n) } })
  await s.at("2027-04-05T08:00:00Z", ["school-often"])
  assert.deepEqual(["PUPL-1", "PUPL-2"].map((id) => s.starts("school-often-pupil", id)), [2, 1])
})

test("a trip whose answers are due is listed the next morning, while the list of another trip is open", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["school"], "2027-02-28T06:00:00Z")
  await s.known(["school-trip-check"])
  s.create("pupil", { title: "Mila", status: "enrolled" })
  const trip = (id: string, title: string, answer_by: string) => {
    s.create("school-trip", { title, status: "asked", fields: { class: "4B", on: "2027-04-20", answer_by } })
    s.create("trip-answer", { title: "a", fields: { trip: id, pupil: "PUPL-1" } })
  }
  const open = () => s.needs().map((need) => JSON.stringify(need).match(/STRP-\d/)?.[0]).sort()
  trip("STRP-1", "Zoo", day(1))
  // A list is open for a day: one asked some seconds after half past is still there when the next morning's run starts.
  await s.at(`${day(1)}T07:30:20Z`, ["school-trip-check"])
  assert.deepEqual(open(), ["STRP-1"])
  trip("STRP-2", "Mill", day(2))
  await s.at(`${day(2)}T07:30:00Z`, ["school-trip-check"])
  assert.deepEqual(open(), ["STRP-1", "STRP-2"])
})

test("an offer answered after its hold was given up puts no second copy on the shelf", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["library"], "2027-02-28T06:00:00Z")
  await s.known(["library-daily"])
  s.create("library-title", { title: "Emma", fields: { copies: 1, on_shelf: 1 } })
  s.create("library-loan", { title: "b", status: "waiting", fields: { book: "TTL-1" } })
  await s.at(`${day(1)}T08:00:00Z`, ["library-daily"])
  assert.deepEqual([s.get("library-loan", "LOAN-1").status, s.get("library-title", "TTL-1").fields.on_shelf], ["held", 0])
  await s.at(`${day(9)}T08:00:00Z`, ["library-daily"])
  await s.answer("library-hold", "LOAN-1", "release")
  await s.answer("library-return", undefined, "cancel")
  assert.deepEqual([s.get("library-loan", "LOAN-1").status, s.get("library-title", "TTL-1").fields.on_shelf], ["cancelled", 1])
})
