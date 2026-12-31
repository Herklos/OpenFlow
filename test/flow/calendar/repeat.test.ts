import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { domainCalendar } from "../../../src/flow/calendar/feed.ts"
import { nextOccurrence, occurrences, rhythm } from "../../../src/flow/calendar/repeat.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { readIcs } from "../../../src/flow/files/calendar/ics.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { resolveScreen, screenData } from "../../../src/flow/screens/index.ts"
import { loadDomains } from "../../../src/flow/def/domain/load.ts"
import { project, run } from "../host/helpers.ts"

const REPEAT = { from: "starts", every: "every", until: "ends" }
const dates = (starts: string, every: string, from: string, to: string, ends?: string) =>
  occurrences(REPEAT, { starts, every, ...(ends ? { ends } : {}) }, from, to, "Europe/Paris")

test("a short month uses its last day and the next goes back to the first date's", () => {
  assert.deepEqual(dates("2026-01-31", "month", "2026-01-01", "2026-05-31"), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"])
  assert.deepEqual(dates("2028-02-29", "year", "2029-01-01", "2032-12-31"), ["2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"])
  assert.deepEqual(dates("2026-03-02", "2 weeks", "2026-03-03", "2026-04-13", "2026-04-12"), ["2026-03-16", "2026-03-30"])
  // The clock stays across the change of clocks.
  assert.deepEqual(dates("2026-03-28T09:00", "day", "2026-03-28", "2026-03-30"), ["2026-03-28T09:00", "2026-03-29T09:00", "2026-03-30T09:00"])
  assert.equal(dates("2000-01-01", "day", "2026-01-01", "2030-01-01").length, 500)
  assert.equal(nextOccurrence(REPEAT, { starts: "2026-01-31", every: "3 months" }, "2026-01-31"), "2026-04-30")
  assert.equal(nextOccurrence(REPEAT, { starts: "2026-01-31", every: "month", ends: "2026-02-10" }, "2026-02-01"), null)
  assert.equal(nextOccurrence(REPEAT, { starts: "2026-01-31" }, "2026-01-01"), "2026-01-31")
  assert.equal(rhythm("monthly"), undefined)
  assert.throws(() => dates("2026-01-31", "monthly", "2026-01-01", "2026-05-31"), /write day, week/)
})

const KIND = `version: 1
prefix: RNT
statuses: [ { id: active }, { id: ended, done: true } ]
fields:
  starts: { type: string, format: date }
  every: { type: string }
  ends: { type: string, format: date }
repeat: { from: starts, every: every, until: ends }
`
const FLOW = `version: 1
inputs: { id: { type: string }, on: { type: string } }
triggers:
  - { type: occurrence, kind: rent, before: 3d, inputs: { id: "{{ record.id }}", on: "{{ occurrence }}" } }
nodes:
  - { id: get, type: record, action: get, kind: rent, record: "{{ inputs.id }}" }
  - { id: say, type: set, values: { next: "{{ next_occurrence(nodes.get.output, inputs.on) }}", all: "{{ occurrences(nodes.get.output, '2026-02-01', '2026-03-31') }}" } }
edges: [ { from: get, to: say } ]
outputs: { next: nodes.say.output.next, all: nodes.say.output.all }
`
const DOMAIN = `version: 1
flows: [ remind ]
timezone: Europe/Paris
screens: [ { id: due, type: records, kind: rent, view: calendar, date_field: starts } ]
`

function setup(t: Parameters<typeof project>[0]) {
  const p = project(t, { remind: FLOW }, "version: 1\nproviders: { m: { type: mock } }\nruns: { keep_days: 400 }\n")
  p.write(".flows/kinds/rent.yaml", KIND)
  p.write(".flows/domains/homes.yaml", DOMAIN)
  const add = (fields: Record<string, string>) =>
    createRecord({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date("2026-01-01T00:00:00Z") }, "rent", { fields: { title: "Flat", ...fields } })
  return { ...p, add }
}

test("a rhythm nobody can read is refused when written, and repeat must name date fields", (t) => {
  const p = setup(t)
  assert.throws(() => p.add({ starts: "2026-01-31", every: "monthly" }), /must be day, week/)
  p.write(".flows/kinds/rent.yaml", KIND.replace("from: starts", "from: every"))
  assert.match(loadKinds(p.root)[0]!.problems[0]!.message, /is not a field with format: date/)
  p.write(".flows/kinds/rent.yaml", KIND.replace("repeat:", "# repeat:"))
  const flow = loadFlows(p.root, loadConfig(p.root).config)[0]!
  assert.match(flow.problems[0]!.message, /does not repeat/)
})

test("the calendar screen and the address give each date in the range", (t) => {
  const p = setup(t)
  p.add({ starts: "2026-01-31", every: "month" })
  const config = loadConfig(p.root).config
  const flows = loadFlows(p.root, config)
  const data = screenData({ root: p.root, config, flows, domains: loadDomains(p.root, flows), runs: [], now: Date.parse("2026-02-10T12:00:00Z") })
  const screen = data.domains[0]!.def!.screens[0]!
  const rows = (month?: string) => {
    const payload = resolveScreen(data, { kind: "domain", name: "homes" }, screen, ["remind"], { month })
    return payload.type === "records" ? payload.rows.map((row) => [row.date, row.occurrence]) : []
  }
  assert.deepEqual(rows(), [["2026-01-31", "2026-01-31"], ["2026-02-28", "2026-02-28"]])
  assert.deepEqual(rows("2026-04"), [["2026-03-31", "2026-03-31"], ["2026-04-30", "2026-04-30"]])
  const events = readIcs(domainCalendar(p.root, "homes", new Date("2026-02-10T12:00:00Z"))!)
  assert.equal(events.length, 13)
  assert.deepEqual(events.slice(0, 2).map((e) => [e.id, e.start]), [["RNT-1-starts-2026-01-31@openflow", "2026-01-31"], ["RNT-1-starts-2026-02-28@openflow", "2026-02-28"]])
})

test("one run for each date, before it, never twice, also after a restart", async (t) => {
  const p = setup(t)
  p.add({ starts: "2026-01-31", every: "month" })
  let clock = Date.parse("2026-02-20T12:00:00Z")
  const { startHost } = await import("../../../src/flow/host/index.ts")
  const logs: string[] = []
  const pass = async () => {
    const host = await startHost({ root: p.root, now: () => new Date(clock), log: (line) => logs.push(line) })
    await host.engine.idle()
    await host.close()
  }
  const ran = () => p.runs("remind")
  await pass()
  assert.equal(ran().length, 0)
  // Three days before 28 February, at midnight in Paris.
  clock = Date.parse("2026-02-24T22:59:00Z")
  await pass()
  assert.equal(ran().length, 0)
  clock = Date.parse("2026-02-24T23:00:00Z")
  await pass()
  await pass()
  assert.equal(ran().length, 1, logs.join("\n"))
  assert.equal(p.runs("remind")[0]!.status, "succeeded")
  const state = JSON.parse(readFileSync(join(p.root, ".flows/state/occurrences.json"), "utf8"))
  assert.deepEqual(Object.keys(state.triggers["remind:rent#0"].done), ["RNT-1 2026-02-28"])
  // Nothing ran for weeks: 31 March was due 6 days ago and starts once; 28 February stays answered.
  clock = Date.parse("2026-04-03T12:00:00Z")
  await pass()
  await pass()
  assert.equal(ran().length, 2, logs.join("\n"))
  // And a date due more than 7 days ago starts nothing.
  clock = Date.parse("2026-06-10T12:00:00Z")
  await pass()
  assert.equal(ran().length, 2)
  // A clock set back starts nothing again.
  clock = Date.parse("2026-04-03T12:00:00Z")
  await pass()
  assert.equal(ran().length, 2)
})

test("a record made after its run was due starts at once while its date is ahead, and once", async (t) => {
  const p = setup(t)
  p.write(".flows/flows/remind.yaml", FLOW.replace("before: 3d", "before: 60d"))
  p.add({ starts: "2026-03-10", every: "year" })
  const { startHost } = await import("../../../src/flow/host/index.ts")
  // The last is more than 40 days after the run was due, when what was answered long ago is let go.
  for (const at of ["2026-02-20T12:00:00Z", "2026-02-20T13:00:00Z", "2026-03-09T12:00:00Z"]) {
    const host = await startHost({ root: p.root, now: () => new Date(at) })
    await host.engine.idle()
    await host.close()
  }
  assert.equal(p.runs("remind").length, 1)
})

test("a host killed before the run was made starts it once at the next start", async (t) => {
  const p = setup(t)
  p.add({ starts: "2026-02-01", every: "month" })
  const firing = { flow: "remind", inputs: { id: "RNT-1", on: "2026-03-01" }, run: "r-20260226-000000-0000abcd", trigger: "occurrence" }
  const done = { "RNT-1 2026-03-01": "2026-02-25T23:00:00.000Z" }
  p.write(".flows/state/occurrences.json", JSON.stringify({ triggers: { "remind:rent#0": { since: "2026-02-01T00:00:00.000Z", done } }, pending: { [firing.run]: firing } }))
  const { startHost } = await import("../../../src/flow/host/index.ts")
  for (let i = 0; i < 2; i++) {
    const host = await startHost({ root: p.root, now: () => new Date("2026-02-27T12:00:00Z") })
    await host.engine.idle()
    await host.close()
  }
  assert.deepEqual(p.runs("remind").map((r) => [r.id, r.status]), [[firing.run, "succeeded"]])
})

test("a file replaced afterwards: a moved date runs again, a lost state file starts nothing twice", async (t) => {
  const p = setup(t)
  p.add({ starts: "2026-03-01", every: "year" })
  const { startHost } = await import("../../../src/flow/host/index.ts")
  const pass = async () => {
    const host = await startHost({ root: p.root, now: () => new Date("2026-02-27T12:00:00Z") })
    await host.engine.idle()
    await host.close()
  }
  await pass()
  p.write(".flows/state/occurrences.json", "not json")
  await pass()
  assert.equal(p.runs("remind").length, 1)
  const file = join(p.root, ".flows/records/rent/RNT-1.md")
  writeFileSync(file, readFileSync(file, "utf8").replace("2026-03-01", "2026-03-02"))
  await pass()
  assert.equal(p.runs("remind").length, 2)
  // A record that is done with starts nothing more.
  writeFileSync(file, readFileSync(file, "utf8").replace("2026-03-02", "2026-02-28").replace("status: active", "status: ended"))
  await pass()
  assert.equal(p.runs("remind").length, 2)
})

test("the expressions work on a record a run read", async (t) => {
  const p = setup(t)
  p.add({ starts: "2026-01-31", every: "month" })
  const host = await p.host({ schedule: false })
  const done = await run(host, "remind", { id: "RNT-1", on: "2026-02-28" })
  assert.deepEqual(done.outputs, { next: "2026-03-31", all: ["2026-02-28", "2026-03-31"] })
})

test("a day given to an input that needs a time is an error, and the text shown works", async (t) => {
  const p = setup(t)
  const check = (at: string) => {
    p.write(".flows/flows/remind.yaml", FLOW.replace("on: { type: string }", "on: { type: string, format: datetime }").replace(`on: "{{ occurrence }}"`, `on: ${JSON.stringify(at)}`))
    return loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "remind")!.problems.filter((one) => one.severity === "error").map((one) => one.message)
  }
  assert.match(check("{{ occurrence }}").join(), /`occurrence` is a day: add the time, such as "\{\{ occurrence \}\}\{\{ slice\(record\.starts, 10, 16\) \}\}"/)
  assert.deepEqual(check("{{ occurrence }}{{ slice(record.starts, 10, 16) }}"), [])
})

test("`before: 4wh` counts back working hours from the start of the date", async (t) => {
  const p = setup(t)
  p.write(".flows/flows/remind.yaml", FLOW.replace("before: 3d", "before: 4wh"))
  p.add({ starts: "2026-02-28", every: "year" })
  let clock = Date.parse("2026-02-20T12:00:00Z")
  const { startHost } = await import("../../../src/flow/host/index.ts")
  const pass = async () => {
    const host = await startHost({ root: p.root, now: () => new Date(clock), log: () => {} })
    await host.engine.idle()
    await host.close()
  }
  // Saturday 28 February starts after a Friday of which the last four hours count: 20:00 in Paris.
  await pass()
  clock = Date.parse("2026-02-27T18:59:00Z")
  await pass()
  assert.equal(p.runs("remind").length, 0)
  clock = Date.parse("2026-02-27T19:00:00Z")
  await pass()
  assert.equal(p.runs("remind").length, 1)
})
