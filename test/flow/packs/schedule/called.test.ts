// Flows that call a flow for each due item: an open question holds back no later one, and is not asked twice.
import assert from "node:assert/strict"
import { test } from "node:test"
import { startHost } from "../../../../src/flow/host/index.ts"
import { applyRecord } from "../../../../src/flow/records/gesture.ts"
import { listRecords } from "../../../../src/flow/records/store.ts"
import { listRuns, readNeeds } from "../../../../src/flow/run/index.ts"
import type { Json } from "../../../../src/flow/types.ts"
import { project } from "../helpers.ts"

type Values = { id?: string; title?: string; status?: string; fields?: Record<string, Json> }
type Case = {
  pack: string
  flow: string
  asks: string
  kind: string
  /** The record that is due on `day`. */
  due: (day: string) => Values
  /** Due through another record: the asset of a review date. */
  through?: (id: string, day: string) => { kind: string } & Values
  /** Asked again some weeks after "not now". */
  again: boolean
  /** A late answer, what was changed by hand before it, and what must still stand after it. */
  late?: { choice: string; fields?: Record<string, Json>; changed: Values; status: string }
}

const CASES: Case[] = [
  { pack: "care", flow: "care-reviews", asks: "care-review", kind: "care-person", due: (day) => ({ status: "active", fields: { name: `Edith ${day}`, review_on: day } }), again: true },
  { pack: "content", flow: "content-refresh", asks: "content-refresh-one", kind: "article", due: () => ({ status: "published", fields: { publish_on: "2026-01-01" } }), again: true, late: { choice: "update", changed: { status: "retired" }, status: "retired" } },
  { pack: "data", flow: "data-quality-due", asks: "data-quality", kind: "dataset", due: () => ({ status: "unchecked", fields: { file: "a.csv", refresh: "daily" } }), again: true, late: { choice: "accept", fields: { note: "Known" }, changed: { status: "retired" }, status: "retired" } },
  { pack: "events", flow: "event-chase", asks: "event-task-chase", kind: "event-task", due: (day) => ({ status: "todo", fields: { due: day } }), again: true, late: { choice: "dropped", changed: { status: "done" }, status: "done" } },
  { pack: "finance", flow: "chase-late", asks: "chase-invoice", kind: "invoice", due: (day) => ({ status: "sent", fields: { direction: "to_collect", due: day } }), again: true, late: { choice: "sent", changed: { status: "paid" }, status: "paid" } },
  { pack: "grants", flow: "grant-reports-due", asks: "grant-report", kind: "grant-report", due: (day) => ({ status: "due", fields: { due: day } }), again: true, late: { choice: "sent", fields: { submitted_on: "2027-05-01" }, changed: { status: "waived" }, status: "waived" } },
  { pack: "health", flow: "practice-recalls", asks: "practice-recall", kind: "practice-patient", due: (day) => ({ status: "active", fields: { name: `Karl ${day}`, recall_on: day } }), again: true },
  { pack: "legal", flow: "contract-dates", asks: "contract-obligation", kind: "obligation", due: (day) => ({ status: "open", fields: { due: day } }), again: true, late: { choice: "dropped", changed: { status: "done" }, status: "done" } },
  { pack: "operations", flow: "ops-reviews", asks: "ops-review-asset", kind: "it-asset", due: (day) => ({ status: "active", fields: { review_due: day } }), again: true, late: { choice: "retire", changed: { status: "retired" }, status: "retired" } },
  { pack: "operations", flow: "ops-reviews", asks: "ops-review-asset", kind: "it-asset", due: () => ({ status: "active" }), through: (id, day) => ({ kind: "asset-review", status: "open", fields: { asset: id, due: day } }), again: true },
  { pack: "product", flow: "outcome-reviews", asks: "outcome-review", kind: "brief", due: (day) => ({ status: "approved", fields: { review_on: day } }), again: true, late: { choice: "met", fields: { result: "40 a week" }, changed: { status: "parked" }, status: "parked" } },
  { pack: "production", flow: "production-late", asks: "production-milestone", kind: "production-milestone", due: (day) => ({ status: "open", fields: { due: day } }), again: true, late: { choice: "dropped", fields: { why: "Cut" }, changed: { status: "met" }, status: "met" } },
  { pack: "property", flow: "property-renewals", asks: "property-renewal", kind: "lease", due: (day) => ({ status: "active", fields: { ends: day } }), again: true, late: { choice: "offer", fields: { rent: 900, letter: "Dear tenant" }, changed: { status: "ended" }, status: "ended" } },
  // "Leave it as it is" ends the matter for that date.
  { pack: "sales", flow: "sales-follow-ups", asks: "sales-follow-up", kind: "deal", due: (day) => ({ status: "discovery", fields: { next_step_on: day } }), again: false, late: { choice: "moved", fields: { next_step_on: "2027-07-01" }, changed: { status: "won", fields: { next_step_on: "2027-03-01" } }, status: "won" } },
  // Two contacts with one address make a pair; the pair is what is asked about.
  { pack: "contacts", flow: "contacts-doubles", asks: "contacts-pair", kind: "contact", due: (day) => ({ fields: { name: `Ana ${day}`, email: `${day}@acme.example` } }), through: (_, day) => ({ kind: "contact", fields: { name: `Rui ${day}`, email: `${day}@acme.example` } }), again: true },
]

test("by the schedule of a host: an open question holds back no later one, is not asked twice, and a late answer undoes nothing", { timeout: 85_000 }, async (t) => {
  const p = project(t)
  const made = p.cli("init", ...[...new Set(CASES.map((one) => one.pack))].flatMap((pack) => ["--pack", pack]), "--provider", "mock")
  assert.equal(made.code, 0, made.out + made.err)
  p.write(".flows/config.yaml", `${p.read(".flows/config.yaml").replace(/^timezone:.*\n/m, "")}\ntimezone: UTC\n`)
  const root = p.dir
  // 1 March 2027 is a Monday.
  let clock = new Date("2027-03-01T06:00:00Z")
  const record = (action: "create" | "update", kind: string, values: Values) => {
    const done = applyRecord(root, { type: "record", action, kind, ...values }, clock)
    assert.ok(done.ok, `${kind}: ${JSON.stringify(done)}`)
    return listRecords(root, kind).records
  }
  /** Makes one due record for each case; gives what each is asked about with, the first input of the called flow. */
  const add = (day: string, keep: (one: Case) => boolean = () => true) => CASES.map((one) => {
    if (!keep(one)) return ""
    const make = (kind: string, { ...values }: Values) => {
      const before = new Set(listRecords(root, kind).records.map((r) => r.id))
      return record("create", kind, { ...(values.fields?.name ? {} : { title: `${kind} ${day}` }), ...values }).find((r) => !before.has(r.id))!.id
    }
    const id = make(one.kind, one.due(day))
    if (one.through) {
      const { kind, ...values } = one.through(id, day)
      make(kind, values)
    }
    return id
  })
  const first = add("2027-03-01")
  // More than the four items a `for_each` works on at once when it does not say. `content-refresh` asks five a week.
  const many = (one: Case) => one.pack !== "content"
  const crowd = ["2027-02-22", "2027-02-23", "2027-02-24", "2027-02-25"].map((day) => add(day, many))
  const host = await startHost({ root, now: () => clock, log: () => {} })
  t.after(() => host.close())

  type Fired = { last: string; run?: string }
  const fired = (flow: string): Fired | undefined => {
    try { return Object.entries(JSON.parse(p.read(".flows/state/triggers.json")) as Record<string, Fired>).find(([key]) => key.startsWith(`${flow}#`))?.[1] } catch { return }
  }
  const until = async (what: () => unknown) => {
    for (const end = Date.now() + 40_000; !what(); await new Promise((resolve) => setTimeout(resolve, 20))) assert.ok(Date.now() < end, `timed out waiting for ${what}`)
  }
  const flows = [...new Set(CASES.map((one) => one.flow))]
  /** Sets the clock; every flow has a slot since the last time, and must start for it. */
  const at = async (time: string) => {
    const before = new Map(flows.map((flow) => [flow, fired(flow)?.run]))
    clock = new Date(time)
    await until(() => flows.every((flow) => fired(flow)?.last === clock.toISOString()))
    assert.deepEqual(flows.filter((flow) => fired(flow)!.run === before.get(flow)), [], `held back at ${time}`)
    for (const flow of flows) {
      const run = fired(flow)!.run!
      await until(() => host.engine.get(run))
      await host.engine.idle(run)
    }
  }
  const about = (run: string) => { const { flow, inputs } = host.engine.get(run)!; return `${flow} ${Object.values(inputs)[0]}` }
  const called = new Set(CASES.map((one) => one.asks))
  const asked = () => readNeeds(root).map((need) => about(need.run)).filter((one) => called.has(one.split(" ")[0]!)).sort()
  const names = (ids: string[], keep: (one: Case) => boolean = () => true) => CASES.flatMap((one, i) => (keep(one) ? [`${one.asks} ${ids[i]}`] : []))
  const answer = async (name: string, choice?: string, fields: Record<string, Json> = {}) => {
    const need = readNeeds(root).find((one) => about(one.run) === name)!
    const options = (need as unknown as { request: { options: { id: string; recommended?: boolean }[] } }).request.options
    const done = await host.engine.apply({ type: "decide", run: need.run, node: need.node, choice: choice ?? options.find((one) => one.recommended)!.id, fields })
    assert.ok(done.ok, `${name}: ${JSON.stringify(done)}`)
    await host.engine.idle(need.run)
  }

  const open = crowd.flatMap((ids) => names(ids, many))
  await until(() => flows.every(fired))
  await at("2027-03-02T10:00:00Z")
  assert.deepEqual(asked(), [...names(first), ...open].sort(), "each is asked about")

  // Five weeks on, past every "not again for so many days", with nothing answered.
  const second = add("2027-04-01")
  await at("2027-04-05T10:00:00Z")
  const both = [...names(first), ...names(second), ...open].sort()
  assert.deepEqual(asked(), both, "what is new is asked about, and what is open not a second time")

  for (const name of names(first)) await answer(name)
  assert.deepEqual(asked(), [...names(second), ...open].sort())
  await at("2027-05-10T10:00:00Z")
  assert.deepEqual(asked(), [...names(first, (one) => one.again), ...names(second), ...open].sort(), "what was put off comes round again")

  for (const [i, one] of CASES.entries()) {
    if (!one.late) continue
    const id = second[i]!
    record("update", one.kind, { id, ...one.late.changed })
    await answer(`${one.asks} ${id}`, one.late.choice, one.late.fields)
    const now = listRecords(root, one.kind).records.find((r) => r.id === id)!
    assert.equal(now.status, one.late.status, `${one.asks}: a late answer leaves what was closed meanwhile`)
    for (const [name, value] of Object.entries(one.late.changed.fields ?? {})) assert.equal(now.fields[name], value, one.asks)
  }
  assert.deepEqual(listRuns(root).filter((run) => run.status === "failed").map((run) => `${run.flow}: ${run.error}`), [])
})
