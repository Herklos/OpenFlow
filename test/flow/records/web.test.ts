import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadDomains, loadFlows } from "../../../src/flow/def/index.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { finished, start } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { records } from "./fixture.ts"

const FLOW = `version: 1
nodes:
  save: { type: record, action: create, kind: invoice, fields: { title: From a run, supplier: Acme, due: "2026-04-02" } }
screens:
  - { id: pay, type: records, kind: invoice, view: board, columns: [amount, supplier] }
  - { id: list, type: records, kind: invoice, where: "record.amount > 10", columns: [id, amount] }
  - { id: large, type: records, kind: invoice, where: "record.amount > 1000" }
  - { id: dates, type: records, kind: invoice, view: calendar, date_field: due }
  - { id: orders, type: records, kind: order, view: tree }
`

async function setup() {
  const p = records({ f: FLOW })
  createRecord(p.writer(), "order", { title: "Root" })
  createRecord(p.writer(), "order", { fields: { title: "Child", parent: "ORD-1" } })
  createRecord(p.writer(), "invoice", { fields: { title: "Old", supplier: "s", amount: 40, order: "ORD-1" }, body: "secret body" })
  const engine = await p.engine()
  const run = (await finished(engine, await start(engine, "f"))).id
  await engine.close()
  const web = await serve(p.root)
  const get = async (path: string) => {
    const answer = await call(web, `/api/flow/${path}`)
    return { status: answer.status, body: answer.json }
  }
  return { ...p, run, web, get }
}

test("kinds, records and one record with its links and runs", async () => {
  const p = await setup()
  assert.deepEqual((await p.get("kinds")).body.kinds.map((k: { name: string }) => k.name), ["invoice", "order"])
  const list = (await p.get("records?kind=invoice&q=from")).body
  assert.deepEqual([list.total, list.records.map((r: { id: string }) => r.id), "body" in list.records[0]], [1, ["INV-2"], false])
  assert.equal((await p.get(`records?where=${encodeURIComponent("record.amount > 10")}`)).body.total, 1)
  const made = (await p.get("records/INV-2")).body
  assert.equal(made.record.updated_by, p.run)
  assert.deepEqual(made.runs.map((r: { id: string }) => r.id), [p.run])
  assert.deepEqual((await p.get("records/ORD-1")).body.links.map((l: { id: string }) => l.id).sort(), ["INV-1", "ORD-2"])
  assert.equal((await p.get("records/INV-9")).status, 404)
  assert.equal((await p.get("records/..%2Fx")).status, 404)
  assert.equal((await p.get("records?kind=nope")).status, 404)
  assert.equal((await p.get("records?where=record.nope")).status, 400)
})

test("the records screen for a board, a table, a calendar and a tree", async () => {
  const p = await setup()
  const screen = async (id: string) => (await p.get(`screens/flow/f/${id}`)).body
  const board = await screen("pay")
  assert.equal(board.group_by, "status")
  assert.deepEqual(board.groups.map((g: { id: string; count: number }) => [g.id, g.count]), [["received", 2], ["approved", 0], ["paid", 0]])
  assert.deepEqual(board.rows[0].values, { amount: 40, supplier: "s" })
  assert.equal(board.rows[0].group, "received")
  assert.ok(!JSON.stringify(board).includes("secret body"))
  const table = await screen("list")
  assert.deepEqual([table.view, table.total, table.rows.map((r: { id: string }) => r.id)], ["table", 1, ["INV-1"]])
  const large = await screen("large")
  assert.deepEqual([large.total, large.hidden, table.hidden], [0, 2, undefined])
  assert.deepEqual((await screen("dates")).rows.map((r: { date?: string }) => r.date), [undefined, "2026-04-02"])
  assert.deepEqual((await screen(`list?where=${encodeURIComponent("record.amount > 1000")}`)).total, 0)
  assert.equal((await screen(`dates?where=${encodeURIComponent("record.amount == 40")}`)).total, 1)
  assert.equal((await screen("dates?where=record.nope")).problems.length, 1)
  const tree = await screen("orders")
  assert.deepEqual([tree.group_by, tree.rows.map((r: { parent?: string }) => r.parent)], ["parent", [undefined, "ORD-1"]])
})

const TAKES = (when = "") => `version: 1
title: Chase it
inputs:
  note: { type: string }
  bill: { type: string, kind: invoice, required: true${when} }
nodes:
  save: { type: set, values: { done: true } }
`

test("a record gives the flows that can start with it", async () => {
  const p = records({ chase: TAKES(), big: TAKES(`, when: "record.amount > 100"`), broken: `${TAKES()}  x: { type: nope }\n`, plain: FLOW })
  createRecord(p.writer(), "order", { title: "Root" })
  createRecord(p.writer(), "invoice", { fields: { title: "Small", supplier: "s", amount: 40 } })
  createRecord(p.writer(), "invoice", { fields: { title: "Large", supplier: "s", amount: 400 } })
  const web = await serve(p.root)
  const flows = async (id: string) => (await call(web, `/api/flow/records/${id}`)).json.flows
  assert.deepEqual(await flows("INV-1"), [{ name: "chase", input: "bill", title: "Chase it" }])
  assert.deepEqual((await flows("INV-2")).map((f: { name: string }) => f.name), ["big", "chase"])
  assert.deepEqual(await flows("ORD-1"), [])
  // For several at once, each flow says which it takes.
  const many = (await call(web, "/api/flow/kinds/invoice/flows?ids=INV-1,INV-2,INV-9")).json
  assert.deepEqual(many.flows.map((f: { name: string; takes: string[] }) => [f.name, f.takes]), [["big", ["INV-2"]], ["chase", ["INV-1", "INV-2"]]])
  assert.equal(many.at_once, 4)
  assert.deepEqual((await call(web, "/api/flow/kinds/invoice/flows")).json.flows, [])
  assert.equal((await call(web, "/api/flow/kinds/nope/flows")).status, 404)
})

test("a domain's records screen is checked against the kind", () => {
  const p = records({ f: FLOW })
  p.write(".flows/domains/money.yaml", "version: 1\nflows: [f]\nscreens:\n  - { type: records, kind: invoice, view: tree }\n  - { id: b, type: records, kind: invoice, group_by: nope }\n")
  const [domain] = loadDomains(p.root, loadFlows(p.root, loadConfig(p.root).config))
  const text = domain!.problems.map((x) => `${x.path}: ${x.message}`).join("\n")
  assert.match(text, /screens\.0\.group_by: a tree needs a field/)
  assert.match(text, /screens\.1\.group_by: kind "invoice" has no field "nope"/)
})

test("the gesture moves a card through the host, and a stale base is a conflict", async (t) => {
  const p = await setup()
  const host = await startHost({ root: p.root, schedule: false })
  t.after(() => host.close())
  const hash = (await p.get("records/INV-1")).body.record.hash
  const move = (status: string) => call(p.web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "record", action: "update", kind: "invoice", id: "INV-1", status, base: hash } } })
  const moved = await move("approved")
  assert.equal(moved.status, 200, moved.body)
  assert.equal(moved.json.data.id, "INV-1")
  const stale = await move("paid")
  assert.deepEqual([stale.status, stale.json.error], [409, "conflict"])
  assert.match(stale.json.message, /status "approved"/)
  assert.equal((await p.get("records/INV-1")).body.record.updated_by, "owner")
})
