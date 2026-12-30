import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { cutText, type RecordRow } from "../../../apps/openflow/src/records/model/records.ts"
import type { KindDef } from "../../../src/flow/types.ts"
import { call, serve } from "./helpers.ts"
import { records } from "../records/fixture.ts"

const FLOW = `version: 1
nodes: { a: { type: set, values: { x: 1 } } }
screens:
  - { id: pay, type: records, kind: invoice, view: board }
  - { id: list, type: records, kind: invoice }
  - { id: dates, type: records, kind: invoice, view: calendar, date_field: due }
`
const ALL = 1300

/** The first ten are still to pay and due in May; all the others are paid, due in June. */
function filled() {
  const p = records({ f: FLOW })
  const dir = join(p.root, ".flows/records/invoice")
  mkdirSync(dir, { recursive: true })
  for (let n = 1; n <= ALL; n++) {
    writeFileSync(join(dir, `INV-${n}.md`), `---\ntitle: Invoice ${n}\nstatus: ${n <= 10 ? "received" : "paid"}\ncreated_at: 2026-01-01T00:00:00.000Z\nupdated_at: 2026-01-01T00:00:00.000Z\nupdated_by: owner\nfields:\n  supplier: Acme\n  amount: 1\n  due: "2026-${n <= 10 ? "05" : "06"}-12"\n---\n`)
  }
  return p
}

type Listed = { total: number; cut?: string; counts?: Record<string, number>; records: { id: string; status: string }[] }

test("a kind with more records than a screen takes", async (t) => {
  const web = await serve(filled().root)
  const get = async (path: string): Promise<any> => (await call(web, `/api/flow/${path}`)).json
  const ids = (list: { id: string }[]) => [list[0]!.id, list.at(-1)!.id, list.length]

  await t.test("the newest are sent, in the order they were made", async () => {
    const list: Listed = await get("records?kind=invoice")
    assert.deepEqual([list.total, list.cut, ...ids(list.records)], [ALL, "newest", "INV-301", "INV-1300", 1000])
    const screen = await get("screens/flow/f/list")
    assert.deepEqual([screen.total, screen.cut, ...ids(screen.rows)], [ALL, "newest", "INV-301", "INV-1300", 1000])
  })

  await t.test("each column of a board has its newest, and counts all it holds", async () => {
    const list: Listed = await get("records?kind=invoice&view=board")
    const of = (status: string) => list.records.filter((r) => r.status === status)
    assert.deepEqual([list.cut, list.counts], ["columns", { received: 10, paid: 1290 }])
    assert.deepEqual([ids(of("received")), ids(of("paid"))], [["INV-1", "INV-10", 10], ["INV-1201", "INV-1300", 100]])
    const screen = await get("screens/flow/f/pay")
    assert.deepEqual([screen.cut, screen.groups.map((g: { count: number }) => g.count), ...ids(screen.rows)], ["columns", [10, 0, 1290], "INV-1", "INV-1300", 110])
  })

  await t.test("a calendar has what falls in its month, however old the record", async () => {
    const list: Listed = await get("records?kind=invoice&view=calendar&date=due&month=2026-05")
    assert.deepEqual([list.total, list.cut, ...ids(list.records)], [ALL, "month", "INV-1", "INV-10", 10])
    assert.deepEqual(ids((await get("screens/flow/f/dates?month=2026-05")).rows), ["INV-1", "INV-10", 10])
    assert.equal((await get("screens/flow/f/dates?month=2026-06")).cut, "newest")
    assert.equal((await get("records?kind=invoice&view=calendar&date=due&month=2026-13")).error, "invalid_query")
  })

  await t.test("an order or a number that was asked for is kept", async () => {
    assert.deepEqual(ids((await get("records?kind=invoice&limit=5")).records), ["INV-1", "INV-5", 5])
    assert.deepEqual(ids((await get("records?kind=invoice&sort=-id&limit=5")).records), ["INV-1300", "INV-1296", 5])
    const few: Listed = await get(`records?kind=invoice&view=board&where=${encodeURIComponent("record.status == 'received'")}`)
    assert.deepEqual([few.total, few.records.length, few.cut, few.counts], [10, 10, undefined, undefined])
  })
})

test("the page says which records are left out", () => {
  const kind = { name: "invoice", title: "Invoices" } as KindDef
  const said = (cut?: "newest" | "columns" | "month") => cutText({ cut, kind, total: 9, records: [{ id: "A" }, { id: "A" }, { id: "B" }] as RecordRow[] })
  assert.deepEqual([said("newest"), said("month"), said("columns"), said()], ["The newest 2 of 9 are shown.", "2 of 9 invoices have a date in these weeks.", "", ""])
})
