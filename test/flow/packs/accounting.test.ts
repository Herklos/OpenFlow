// The accounting pack with a running host: a claim from its receipt to the approval by two people.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { makePersonKey } from "../../../src/flow/people/keys.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { readNeeds } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { settle, until } from "../host/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

test("a receipt becomes a claim that two people approve, neither of them the claimant", async (t) => {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: {}\n  ben: {}\n  cam: {}\n")
  const claim = () => listRecords(p.dir, "expense-claim", loadKinds(p.dir)).records[0]!
  const asked = (node: string) => readNeeds(p.dir).find((n) => n.flow === "expense-claim" && n.node === node)
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const [ana, ben, cam] = ["ana", "ben", "cam"].map((id) => ({ port: web.port, token: makePersonKey(p.dir, id) })) as [typeof web, typeof web, typeof web]
  const decide = (who: typeof web, node: string, choice: string, click: string, fields: Record<string, Json> = {}) =>
    call(who, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run: asked(node)!.run, node, choice, fields }, click_id: click } })

  await settle()
  p.write("inbox/expenses/train.txt", "Rail ticket, 2 March, 42.00 EUR")
  await until(() => asked("complete"), 20_000)
  assert.equal(claim().status, "draft")
  const values = { claimant: "ana", date: "2026-03-02", amount: 42, vat: 3.82, currency: "EUR", category: "travel", reason: "Visit a customer" }
  assert.equal((await decide(ana, "complete", "submit", "c", values)).status, 200)
  await until(() => asked("approve"))
  assert.match(asked("approve")!.request.prompt, /Who started or filled in this claim, or makes it, cannot approve it\./)
  assert.deepEqual([claim().status, claim().fields.amount, claim().fields.receipt], ["submitted", 42, "inbox/expenses/train.txt"])

  const own = await decide(ana, "approve", "approve", "a")
  assert.deepEqual([own.status, own.json.error], [403, "not_yours"])
  assert.equal((await decide(ben, "approve", "approve", "b")).status, 200)
  await until(() => asked("approve")?.request.approvals?.length === 1)
  await settle()
  assert.equal(claim().status, "submitted", "one alone approves nothing")
  assert.equal((await decide(cam, "approve", "approve", "d")).status, 200)
  await until(() => claim().status === "approved")
})

test("a claimant is one of the people, typed or given as an input, and does not approve their own claim", async (t) => {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  // ana may manage: a question proposed to a name that is nobody goes to those who do.
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: { name: Ana Silva, manage: true }\n  ben: {}\n  cam: {}\n")
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const [ana, ben, cam] = ["ana", "ben", "cam"].map((id) => ({ port: web.port, token: makePersonKey(p.dir, id) })) as [typeof web, typeof web, typeof web]
  const asked = (node: string) => readNeeds(p.dir).find((n) => n.flow === "expense-claim" && n.node === node)
  let click = 0
  const send = (who: typeof web, gesture: Record<string, Json>) => call(who, "/api/flow/gesture", { method: "POST", body: { gesture, click_id: `c${click++}` } })
  const decide = (who: typeof web, node: string, choice: string, fields: Record<string, Json> = {}) => send(who, { type: "decide", run: asked(node)!.run, node, choice, fields })

  await settle()
  p.write("train.txt", "Rail ticket, 2 March, 42.00 EUR")
  assert.equal((await send(ana, { type: "start", flow: "expense-claim", inputs: { path: "train.txt", claimant: "A. Silva" } })).status, 200)
  await until(() => asked("complete"), 20_000)
  const values = { date: "2026-03-02", amount: 42, vat: 3.82, currency: "EUR", category: "travel", reason: "Visit a customer" }
  // As proposed, then typed again.
  for (const fields of [values, { ...values, claimant: "A. Silva" }]) {
    const no = await decide(ana, "complete", "submit", fields)
    assert.deepEqual([no.status, no.json.error, no.json.field], [422, "invalid_fields", "claimant"])
  }
  assert.equal((await decide(ana, "complete", "submit", { ...values, claimant: "Ana Silva" })).status, 200)
  await until(() => asked("approve"))
  const claim = () => listRecords(p.dir, "expense-claim", loadKinds(p.dir)).records[0]!
  assert.equal(claim().fields.claimant, "ana")
  const own = await decide(ana, "approve", "approve")
  assert.deepEqual([own.status, own.json.error], [403, "not_yours"])
  assert.equal((await decide(ben, "approve", "approve")).status, 200)
  await until(() => asked("approve")?.request.approvals?.length === 1)
  assert.equal((await decide(cam, "approve", "approve")).status, 200)
  await until(() => claim().status === "approved")
})

async function running(t: TestContext) {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  const make = (kind: string, title: string, fields: Record<string, Json>, status?: string) =>
    createRecord({ root: p.dir, kinds: loadKinds(p.dir), by: "owner", now: new Date() }, kind, { title, fields: { ...fields, ...(status ? { status } : {}) } }).id
  const all = (kind: string) => listRecords(p.dir, kind, loadKinds(p.dir)).records
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  await settle()
  let click = 0
  const send = async (gesture: Record<string, Json>) => {
    const done = await call(web, "/api/flow/gesture", { method: "POST", body: { gesture, click_id: `c${click++}` } })
    assert.equal(done.status, 200, done.body)
  }
  return { ...p, make, all, send }
}

test("whoever filled in a claim before it was sent back does not approve it either", async (t) => {
  const p = project(t)
  const init = p.cli("init", "--pack", "accounting", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: {}\n  ben: {}\n  cam: {}\n")
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const asked = (node: string) => readNeeds(p.dir).find((n) => n.flow === "expense-claim" && n.node === node)
  let click = 0
  const decide = (who: string, node: string, choice: string, fields: Record<string, Json> = {}) =>
    call({ port: web.port, token: makePersonKey(p.dir, who) }, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run: asked(node)!.run, node, choice, fields }, click_id: `c${click++}` } })
  await settle()
  // Nobody started this run, so only the answers say who had a hand in it.
  p.write("inbox/expenses/train.txt", "Rail ticket, 2 March, 42.00 EUR")
  await until(() => asked("complete"), 20_000)
  const values = { claimant: "cam", date: "2026-03-02", amount: 42, vat: 3.82, currency: "EUR", category: "travel", reason: "Visit a customer" }
  assert.equal((await decide("ana", "complete", "submit", values)).status, 200)
  await until(() => asked("approve"))
  assert.equal((await decide("ben", "approve", "back", { note: "Which customer" })).status, 200)
  await until(() => asked("complete"))
  assert.equal((await decide("cam", "complete", "submit", values)).status, 200)
  await until(() => asked("approve"))
  for (const who of ["ana", "cam"]) assert.equal((await decide(who, "approve", "approve")).status, 403, who)
  assert.equal((await decide("ben", "approve", "approve")).status, 200)
})

test("a paid claimant is recorded at once, and neither a second start nor a later claim is mixed in", async (t) => {
  const p = await running(t)
  const claim = (claimant: string) => p.make("expense-claim", claimant, { claimant, amount: 10, currency: "EUR" }, "approved")
  claim("ana"), claim("ana"), claim("ben")
  const statuses = () => p.all("expense-claim").sort((a, b) => a.id.localeCompare(b.id)).map((r) => r.status)
  const asked = () => readNeeds(p.dir).filter((n) => n.flow === "expense-payback-claimant")
  const of = (name: string) => asked().find((n) => n.request.prompt.includes(`To pay back to ${name}`))!
  await p.send({ type: "start", flow: "expense-payback", inputs: {} })
  await until(() => asked().length === 2, 20_000)
  claim("ana")
  await p.send({ type: "decide", run: of("ana").run, node: "ask", choice: "paid" })
  await until(() => statuses()[1] === "paid")
  assert.deepEqual(statuses(), ["paid", "paid", "approved", "approved"], "ben is still asked, and the later claim waits")

  await p.send({ type: "start", flow: "expense-payback", inputs: {} })
  await until(() => asked().length === 2)
  await settle()
  assert.equal(asked().length, 2, "ben is not asked twice")
  assert.match(of("ana").request.prompt, /ECL-4/)
  assert.doesNotMatch(of("ana").request.prompt, /ECL-1/)
})

test("filing files the figures the question showed, also when the draft was worked out again", async (t) => {
  const p = await running(t)
  const scheme = p.make("vat-scheme", "VAT", { starts: "2026-01-01", every: "month" })
  const sale = (vat: number) => p.make("invoice", `Sale ${vat}`, { direction: "to_collect", date: "2026-02-03", amount: vat * 5, vat, currency: "EUR" })
  const asked = () => readNeeds(p.dir).filter((n) => n.flow === "vat-return")
  const start = () => p.send({ type: "start", flow: "vat-return", inputs: { scheme, on: "2026-03-01" } })
  sale(100)
  await start()
  await until(() => asked().length === 1, 20_000)
  const [first] = asked()
  sale(20)
  await start()
  await until(() => asked().length === 2, 20_000)
  assert.equal(p.all("vat-return")[0]!.fields.sales_vat, 120)
  await p.send({ type: "decide", run: first!.run, node: "ask", choice: "filed", fields: { filed_on: "2026-03-02" } })
  await until(() => p.all("vat-return")[0]!.status === "filed")
  const [filed] = p.all("vat-return")
  assert.deepEqual([filed!.fields.sales_vat, filed!.fields.to_pay], [100, 100])
  assert.doesNotMatch(filed!.body, /Sale 20/)
})
