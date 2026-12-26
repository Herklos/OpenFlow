import assert from "node:assert/strict"
import { test } from "node:test"
import { domainCalendar } from "../../../src/flow/calendar/feed.ts"
import { loadDomains } from "../../../src/flow/def/domain/load.ts"
import { dropKey, keyFits, makeKey } from "../../../src/flow/calendar/key.ts"
import { readIcs } from "../../../src/flow/files/calendar/ics.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { project } from "../host/helpers.ts"

const KIND = `version: 1
prefix: JOB
statuses: [ { id: open }, { id: done, done: true } ]
fields:
  due: { type: string, format: date, deadline: true }
  visit: { type: string, format: datetime }
  client: { type: string }
`
const DOMAIN = `version: 1
flows: [ add ]
screens: [ { id: visits, type: records, kind: job, view: calendar, date_field: visit } ]
`
const FLOW = "version: 1\nnodes: { n: { type: record, action: create, kind: job, fields: { title: x } } }\n"

const record = (id: string, status: string, fields: string) => `---\nid: ${id}\ntitle: Roof of ${id}\nstatus: ${status}\nfields: { ${fields.replace(/\n/g, ", ")} }\ncreated_at: 2026-01-01T00:00:00Z\nupdated_at: 2026-01-01T00:00:00Z\nupdated_by: owner\n---\nsecret notes\n`

function setup(t: Parameters<typeof project>[0]) {
  const p = project(t, { add: FLOW })
  p.write(".flows/kinds/job.yaml", KIND)
  p.write(".flows/domains/works.yaml", DOMAIN)
  p.write(".flows/records/job/JOB-1.md", record("JOB-1", "open", "due: 2026-03-10\nvisit: 2026-03-05T09:30:00Z\nclient: Ann Example"))
  p.write(".flows/records/job/JOB-2.md", record("JOB-2", "done", "due: 2026-03-11"))
  return p
}

test("open deadlines and the calendar screens, as titles and dates only", (t) => {
  const p = setup(t)
  const text = domainCalendar(p.root, "works")!
  assert.deepEqual(readIcs(text).map((e) => [e.title, e.start]).sort(), [["Roof of JOB-1 (due)", "2026-03-10"], ["Roof of JOB-1 (visit)", "2026-03-05T09:30:00Z"]])
  assert.doesNotMatch(text, /Ann|secret notes/)
  assert.equal(domainCalendar(p.root, "other"), undefined)
})

test("the address is off until a key is made, and opens only with it", async (t) => {
  const p = setup(t)
  const server = await startFlowWeb({ root: p.root })
  t.after(() => server.close())
  const get = async (path: string) => {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`)
    return { status: response.status, type: response.headers.get("content-type"), text: await response.text() }
  }
  assert.equal((await get("/calendar/works.ics?key=")).status, 404)
  const key = makeKey(p.root)
  const found = await get(`/calendar/works.ics?key=${key}`)
  assert.deepEqual([found.status, found.type], [200, "text/calendar; charset=utf-8"])
  assert.match(found.text, /BEGIN:VCALENDAR/)
  for (const path of [`/calendar/works.ics?key=${key.slice(1)}`, "/calendar/works.ics", `/calendar/none.ics?key=${key}`]) assert.equal((await get(path)).status, 404, path)
  const next = makeKey(p.root)
  assert.ok(!keyFits(p.root, key) && keyFits(p.root, next))
  dropKey(p.root)
  assert.equal((await get(`/calendar/works.ics?key=${next}`)).status, 404)
})

test("`until` makes a record span days, on the page and in the calendar address", async (t) => {
  const p = setup(t)
  p.write(".flows/kinds/job.yaml", `${KIND}  ends: { type: string, format: date }\n`)
  p.write(".flows/domains/works.yaml", DOMAIN.replace("date_field: visit", "date_field: due, until: ends"))
  p.write(".flows/records/job/JOB-1.md", record("JOB-1", "open", "due: 2026-03-10\nends: 2026-03-13"))
  p.write(".flows/records/job/JOB-2.md", record("JOB-2", "done", "due: 2026-03-11\nends: 2026-03-01"))
  const events = readIcs(domainCalendar(p.root, "works")!)
  assert.deepEqual(events.map((e) => [e.start, e.end]).sort(), [["2026-03-10", "2026-03-13"], ["2026-03-11", "2026-03-11"]])

  const server = await startFlowWeb({ root: p.root })
  t.after(() => server.close())
  const screen = await (await fetch(`http://127.0.0.1:${server.port}/api/flow/screens/domain/works/visits`, { headers: { authorization: `Bearer ${server.token}` } })).json() as { until_field: string; rows: { id: string; until?: string }[] }
  assert.equal(screen.until_field, "ends", JSON.stringify(screen).slice(0, 300))
  assert.deepEqual(screen.rows.map((r) => [r.id, r.until]).sort(), [["JOB-1", "2026-03-13"], ["JOB-2", undefined]])

  for (const [until, message] of [["client", /holds no date/], ["nope", /has no field "nope"/]] as const) {
    p.write(".flows/domains/works.yaml", DOMAIN.replace("date_field: visit", `date_field: due, until: ${until}`))
    assert.match(loadDomains(p.root, [])[0]!.problems.map((x) => x.message).join(), message)
  }
})
