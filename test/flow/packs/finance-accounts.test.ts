// The finance pack and bank accounts, with a running engine: who may confirm a changed one, and what is payable meanwhile.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { makePersonKey } from "../../../src/flow/people/keys.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { Engine, listRuns, readNeeds } from "../../../src/flow/run/index.ts"
import type { Json } from "../../../src/flow/types.ts"
import { settle, until } from "../host/helpers.ts"
import { Fake } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

const OLD = "DE89370400440532013000"
const NEW = "GB33BUKB20201555555555"

function finance(t: TestContext) {
  const p = project(t)
  const init = p.cli("init", "--pack", "finance", "--provider", "mock")
  assert.equal(init.code, 0, init.out + init.err)
  const writer = () => ({ root: p.dir, kinds: loadKinds(p.dir), by: "owner", now: new Date() })
  const all = (kind: string) => listRecords(p.dir, kind, loadKinds(p.dir)).records
  const supplier = (id = "SUP-1") => all("supplier").find((r) => r.id === id)!
  const known = (name = "Acme") => createRecord(writer(), "supplier", { title: name, fields: { name, account: OLD, account_ok: OLD } }).id
  const asked = (flow: string) => readNeeds(p.dir).filter((n) => n.flow === flow)
  const checks = () => listRuns(p.dir).filter((r) => r.flow === "supplier-account")
  return { ...p, writer, all, supplier, known, asked, checks }
}

async function running(t: TestContext, p: ReturnType<typeof finance>) {
  const fake = new Fake()
  let read: Record<string, Json> = {}
  fake.script = () => JSON.stringify(read)
  const engine = new Engine({ root: p.dir, config: () => loadConfig(p.dir).config, providers: new Map([["mock", fake]]) })
  await engine.open()
  t.after(() => engine.close())
  const intake = async (number: string, account?: string, supplier = "Acme") => {
    read = { supplier, number, amount: 10, currency: "EUR", ...(account ? { account } : {}) }
    p.write(`inbox/invoices/${number}.txt`, "an invoice")
    const before = fake.calls.length
    const started = await engine.apply({ type: "start", flow: "invoice-intake", inputs: { path: `inbox/invoices/${number}.txt` } })
    assert.ok(started.ok, JSON.stringify(started))
    await until(() => fake.calls.length > before && ["waiting", "queued"].includes(engine.get(started.run!)!.status))
    return started.run!
  }
  const question = (run: string) => readNeeds(p.dir).find((n) => n.run === run)!
  const offered = async (run: string) => {
    await until(() => question(run))
    const { options, prompt } = question(run).request
    return { prompt, ids: options.map((o) => o.id), recommended: options.find((o) => o.recommended)?.id }
  }
  const answer = async (flow: string, choice: string) => {
    await until(() => p.asked(flow).length)
    const [need] = p.asked(flow)
    const done = await engine.apply({ type: "decide", run: need!.run, node: need!.node, choice, fields: flow === "supplier-account" ? { how: "Jo, on the old number" } : {} })
    assert.ok(done.ok, JSON.stringify(done))
  }
  return { engine, intake, question, offered, answer }
}

test("who typed a new account on the page cannot confirm it: it takes two others", async (t) => {
  const p = finance(t)
  appendFileSync(join(p.dir, ".flows/config.yaml"), "people:\n  ana: {}\n  ben: {}\n  cam: {}\n")
  p.known()
  const host = await startHost({ root: p.dir, log: () => {} })
  t.after(() => host.close())
  const web = await serve(p.dir)
  const [ana, ben, cam] = ["ana", "ben", "cam"].map((id) => ({ port: web.port, token: makePersonKey(p.dir, id) })) as [typeof web, typeof web, typeof web]
  const gesture = (who: typeof web, body: Record<string, Json>, click: string) => call(who, "/api/flow/gesture", { method: "POST", body: { gesture: body, click_id: click } })
  await settle()
  assert.equal((await gesture(ana, { type: "record", action: "update", kind: "supplier", id: "SUP-1", fields: { account: NEW } }, "edit")).status, 200)
  await until(() => p.asked("supplier-account").length === 1)
  const [need] = p.asked("supplier-account")
  assert.equal(p.supplier().status, "check")
  assert.match(need!.request.prompt, /THE BANK ACCOUNT HAS CHANGED[\s\S]*ends in 3000: DE89[\s\S]*ends in 5555: GB33[\s\S]*number you already had/)
  const decide = (who: typeof web, click: string) => gesture(who, { type: "decide", run: need!.run, node: "ask", choice: "confirm", fields: { how: "Jo, on the number of the contract" } }, click)
  const own = await decide(ana, "a")
  assert.deepEqual([own.status, own.json.error], [403, "not_yours"])
  assert.equal((await decide(ben, "b")).status, 200)
  await until(() => p.asked("supplier-account")[0]?.request.approvals?.length === 1)
  assert.equal((await decide(ben, "b2")).json.error, "already_approved")
  await settle()
  assert.deepEqual([p.supplier().status, p.supplier().fields.account_ok], ["check", OLD], "one alone confirms nothing")
  assert.equal((await decide(cam, "c")).status, 200)
  await until(() => p.supplier().fields.account_ok === NEW)
  assert.equal(p.supplier().status, "active")
  await settle()
  assert.equal(p.checks().length, 1, "what the check writes starts no other")

  // A first account on a new supplier record is asked about too, and refusing it starts nothing again.
  assert.equal((await gesture(ana, { type: "record", action: "create", kind: "supplier", fields: { name: "Newco", account: OLD } }, "new")).status, 200)
  await until(() => p.asked("supplier-account").length === 1)
  const [first] = p.asked("supplier-account")
  assert.match(first!.request.prompt, /First account/)
  assert.equal((await gesture(ben, { type: "decide", run: first!.run, node: "ask", choice: "reject" }, "r")).status, 200)
  await until(() => p.supplier("SUP-2").fields.account === "")
  await settle()
  assert.deepEqual([p.supplier("SUP-2").status, p.checks().length], ["check", 2])
})

test("an invoice with another account is not payable until the account is confirmed", async (t) => {
  const p = finance(t)
  p.known()
  const { engine, intake, question, offered, answer } = await running(t, p)
  const statuses = () => p.all("invoice").map((r) => r.status)

  // Two invoices with the same new account: one question about it, the second waits for its answer.
  const a = await intake("A-1", NEW)
  await until(() => p.asked("supplier-account").length === 1)
  const b = await intake("A-2", "gb33 bukb.2020-1555 5555 55")
  await settle()
  assert.deepEqual([p.asked("supplier-account").length, p.asked("invoice-intake").length, statuses()], [1, 0, ["held", "held"]])
  await answer("supplier-account", "confirm")
  for (const run of [a, b]) {
    const q = await offered(run)
    assert.deepEqual(q.ids, ["approve", "refuse"])
    assert.match(q.prompt, /Bank account: as checked on /)
  }
  assert.deepEqual([p.asked("supplier-account").length, statuses(), p.supplier().fields.account_ok], [0, ["received", "received"], NEW])

  // A supplier that is set to be checked while the question waits: the yes does not count, it is asked again.
  updateRecord(p.writer(), "supplier", "SUP-1", { status: "check" })
  const approveA = await engine.apply({ type: "decide", run: a, node: "approve", choice: "approve", fields: {} })
  assert.ok(approveA.ok, JSON.stringify(approveA))
  await until(() => question(a)?.request.options.length === 1)
  assert.match(question(a).request.prompt, /BANK DETAILS BEING CHECKED/)
  assert.equal(statuses()[0], "received")
  for (const run of [a, b]) await engine.apply({ type: "cancel", run })
  updateRecord(p.writer(), "supplier", "SUP-1", { status: "active" })

  const c = await intake("C-1", OLD)
  await answer("supplier-account", "reject")
  const refused = await offered(c)
  assert.deepEqual([refused.ids, refused.recommended], [["refuse"], "refuse"])
  assert.match(refused.prompt, /NOT THE CHECKED BANK ACCOUNT/)
  assert.deepEqual([p.supplier().status, p.supplier().fields.account], ["active", NEW])
  await engine.apply({ type: "cancel", run: c })

  // Left open: not payable, also an invoice that names no account asks about the one that was not checked.
  const d = await intake("D-1", OLD)
  await answer("supplier-account", "wait")
  assert.deepEqual((await offered(d)).ids, ["refuse"])
  assert.deepEqual([p.supplier().status, p.supplier().fields.account, p.supplier().fields.account_ok], ["check", OLD, NEW])
  const e = await intake("E-1")
  await until(() => p.asked("supplier-account").length === 1)
  assert.match(p.asked("supplier-account")[0]!.request.prompt, /ends in 3000: DE89/)
  await answer("supplier-account", "block")
  const blocked = await offered(e)
  assert.deepEqual(blocked.ids, ["refuse"])
  assert.match(blocked.prompt, /DO NOT PAY/)
  assert.deepEqual([p.supplier().status, p.supplier().fields.account], ["blocked", NEW])

  // A new supplier with two invoices and two accounts: the second yes does not replace the first account.
  const f = await intake("F-1", OLD, "Newco")
  const g = await intake("G-1", NEW, "Newco")
  for (const run of [f, g]) assert.match((await offered(run)).prompt, /FIRST BANK ACCOUNT, CHECK IT/)
  await engine.apply({ type: "decide", run: f, node: "approve", choice: "approve", fields: {} })
  await until(() => p.supplier("SUP-2"))
  await engine.apply({ type: "decide", run: g, node: "approve", choice: "approve", fields: {} })
  await until(() => question(g)?.request.options.length === 1)
  assert.equal(p.supplier("SUP-2").fields.account_ok, OLD)
})

test("a refused first account holds the supplier until people have checked one", async (t) => {
  const p = finance(t)
  createRecord(p.writer(), "supplier", { title: "Newco", fields: { name: "Newco", account: NEW } })
  const { engine, intake, offered, answer } = await running(t, p)
  const nothingChecked = () => assert.deepEqual([p.supplier().status, p.supplier().fields.account_ok || ""], ["check", ""])

  const a = await intake("A-1", NEW, "Newco")
  await answer("supplier-account", "reject")
  const q = await offered(a)
  assert.deepEqual(q.ids, ["refuse"])
  assert.match(q.prompt, /FIRST BANK ACCOUNT WAS REFUSED.*SUP-1/)
  assert.doesNotMatch(q.prompt, /FIRST BANK ACCOUNT, CHECK IT/)
  nothingChecked()
  await engine.apply({ type: "cancel", run: a })

  // Named again, or another, or none: never one person's yes as a first account.
  const b = await intake("B-1", NEW, "Newco")
  await answer("supplier-account", "wait")
  assert.deepEqual((await offered(b)).ids, ["refuse"])
  await engine.apply({ type: "cancel", run: b })
  const c = await intake("C-1", OLD, "Newco")
  await answer("supplier-account", "reject")
  assert.deepEqual((await offered(c)).ids, ["refuse"])
  await engine.apply({ type: "cancel", run: c })
  const d = await intake("D-1", undefined, "Newco")
  assert.deepEqual((await offered(d)).ids, ["refuse"])
  nothingChecked()
})

test("an invoice without a supplier name, or with one of two, says what was not checked", async (t) => {
  const p = finance(t)
  createRecord(p.writer(), "supplier", { title: "Acme", fields: { name: "Acme" } })
  p.known()
  const { intake, offered } = await running(t, p)
  const two = await offered(await intake("A-1", NEW))
  assert.match(two.prompt, /MORE THAN ONE SUPPLIER HAS THIS NAME \(SUP-1, SUP-2\): ONLY SUP-1 WAS LOOKED AT, THE BANK ACCOUNT IS NOT CHECKED/)
  const unread = await offered(await intake("B-1", NEW, ""))
  assert.match(unread.prompt, /NO SUPPLIER NAME WAS READ: THE BANK ACCOUNT IS NOT CHECKED/)
})
