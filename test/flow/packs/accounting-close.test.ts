// The month close of the accounting pack, with a running engine: what starts it are the records themselves.
import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { listRuns, readNeeds } from "../../../src/flow/run/index.ts"
import { settle, until } from "../host/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

async function running(t: TestContext) {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  const writer = () => ({ root: p.dir, kinds: loadKinds(p.dir), by: "owner", now: new Date() })
  const make = (kind: string, title: string, fields: Record<string, string>) => createRecord(writer(), kind, { title, fields }).id
  const set = (kind: string, id: string, status: string) => updateRecord(writer(), kind, id, { fields: { status } })
  const all = (kind: string) => listRecords(p.dir, kind, loadKinds(p.dir)).records
  const month = make("month-close", "February", { month: "2026-02" })
  const task = make("close-task", "Bank", { close: month })
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  await settle()
  const runs = () => listRuns(p.dir).filter((r) => r.flow === "month-close-finish")
  return { ...p, month, task, set, all, runs }
}

test("a month is closed by finishing its last task", async (t) => {
  const p = await running(t)
  p.set("close-task", p.task, "done")
  await until(() => readNeeds(p.dir).length === 1)
  const [need] = readNeeds(p.dir)
  assert.match(need!.request.prompt, /nothing is open/)
  const web = await serve(p.dir)
  const done = await call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run: need!.run, node: "ask", choice: "close" }, click_id: "a" } })
  assert.equal(done.status, 200, done.body)
  await until(() => p.all("month-close")[0]!.status === "closed")
  await settle()
  const [close] = p.all("month-close")
  assert.ok(close!.fields.closed_on && close!.fields.closed_by, JSON.stringify(close!.fields))
  assert.equal(p.runs().length, 1, "what the flow wrote starts nothing")
})

test("a yes that comes after something opened closes nothing and says so", async (t) => {
  const p = await running(t)
  p.set("close-task", p.task, "done")
  await until(() => readNeeds(p.dir).length === 1)
  p.set("close-task", p.task, "todo")
  const web = await serve(p.dir)
  await call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run: readNeeds(p.dir)[0]!.run, node: "ask", choice: "close" }, click_id: "a" } })
  await until(() => readNeeds(p.dir)[0]?.node === "tell")
  assert.match(readNeeds(p.dir)[0]!.request.prompt, /was NOT closed: something opened while the question waited[^]*Bank/)
  assert.equal(p.all("month-close")[0]!.status, "open")
})

test("a month put at closed by hand with something open goes back to open", async (t) => {
  const p = await running(t)
  p.set("month-close", p.month, "closed")
  await until(() => p.runs().some((r) => r.status === "succeeded"))
  await settle()
  const [close] = p.all("month-close")
  assert.equal(close!.status, "open")
  assert.ok(!close!.fields.closed_on)
  assert.deepEqual(readNeeds(p.dir), [])
  assert.equal(p.runs().length, 1)
})

test("a month reopened and dragged to closed again is checked again", async (t) => {
  const p = await running(t)
  const closed = () => p.all("month-close")[0]!
  p.set("close-task", p.task, "done")
  p.set("month-close", p.month, "closed")
  await until(() => closed().fields.closed_on)
  await settle()
  p.set("close-task", p.task, "todo")
  p.set("month-close", p.month, "open")
  await until(() => !closed().fields.closed_on)
  await settle()
  p.set("month-close", p.month, "closed")
  await until(() => closed().status === "open")
})
