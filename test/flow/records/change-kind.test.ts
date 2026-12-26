import assert from "node:assert/strict"
import { mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { checkGesture } from "../../../src/flow/host/inbox.ts"
import { applyKind } from "../../../src/flow/records/change-kind.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { getRecord, listRecords } from "../../../src/flow/records/store.ts"
import { readLog } from "../../../src/flow/records/log.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { call, serve } from "../web/helpers.ts"
import { INVOICE, records } from "./fixture.ts"

const FILE = ".flows/kinds/invoice.yaml"
const at = new Date("2026-04-01T10:00:00Z")

test("records follow a renamed status and field, and keep what else is in their file", async () => {
  const p = records()
  const one = createRecord(p.writer(), "invoice", { title: "A", status: "approved", fields: { supplier: "Acme", amount: 3 }, body: "Text" })
  createRecord(p.writer(), "invoice", { title: "B", fields: { supplier: "Bolt" } })
  createRecord(p.writer(), "invoice", { title: "C", status: "paid", fields: { supplier: "Coil" } })
  const file = join(p.root, `.flows/records/invoice/${one.id}.md`)
  p.write(`.flows/records/invoice/${one.id}.md`, readFileSync(file, "utf8").replace("supplier: Acme", "supplier: Acme # by phone"))
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/kinds/invoice")).json
  assert.deepEqual(got.used, { total: 3, statuses: { approved: 1, received: 1, paid: 1 }, fields: { supplier: 3, amount: 1 } })

  const source = `# mine\n${INVOICE.replace("{ id: approved }", "{ id: cleared }").replace("supplier:", "vendor:")}`
  const saved = await call(web, "/api/flow/kinds/invoice", { method: "PUT", body: { source, base_hash: got.hash, moves: { statuses: { approved: "cleared" }, fields: { supplier: "vendor" } } } })
  assert.equal(saved.status, 200, saved.body)
  assert.equal(saved.json.changed, 3)
  assert.equal(readFileSync(join(p.root, FILE), "utf8"), source)
  const kinds = loadKinds(p.root)
  const listed = listRecords(p.root, "invoice", kinds)
  assert.deepEqual(listed.problems, [])
  assert.deepEqual(listed.records.map((r) => [r.status, r.fields.vendor]), [["cleared", "Acme"], ["received", "Bolt"], ["paid", "Coil"]])
  assert.match(readFileSync(file, "utf8"), /vendor: Acme # by phone\n {2}amount: 3\n---\nText\n$/)
  assert.deepEqual(readLog(p.root, "invoice", one.id).entries.at(-1)!.changes, { status: ["approved", "cleared"], supplier: ["Acme", null], vendor: [null, "Acme"] })

  // The same request again was made from a file that is gone.
  const stale = await call(web, "/api/flow/kinds/invoice", { method: "PUT", body: { source, base_hash: got.hash } })
  assert.deepEqual([stale.status, stale.json.error], [409, "kind_changed"])
})

test("two statuses can change places, and one that is removed gives its records to another", () => {
  const p = records()
  for (const status of ["received", "approved", "paid"]) createRecord(p.writer(), "invoice", { title: status, status, fields: { supplier: "x" } })
  const base = () => loadKinds(p.root).find((k) => k.name === "invoice")!.hash
  const swap = applyKind(p.root, { type: "kind", kind: "invoice", source: INVOICE, base: base(), moves: { statuses: { received: "approved", approved: "received" } } }, at)
  assert.deepEqual(swap.ok && swap.data, { kind: "invoice", hash: base(), changed: 2 })
  const fewer = INVOICE.replace("{ id: approved }, ", "")
  assert.ok(applyKind(p.root, { type: "kind", kind: "invoice", source: fewer, base: base(), moves: { statuses: { approved: "received" } } }, at).ok)
  assert.deepEqual(listRecords(p.root, "invoice").records.map((r) => r.status), ["received", "received", "paid"])
})

test("a save that would lose or orphan something is refused and changes nothing", () => {
  const p = records()
  const one = createRecord(p.writer(), "invoice", { title: "A", fields: { supplier: "Acme", due: "May" } })
  const base = loadKinds(p.root).find((k) => k.name === "invoice")!.hash
  const save = (source: string, moves?: object, given: string | undefined = base) => {
    const done = applyKind(p.root, { type: "kind", kind: "invoice", source, base: given, moves }, at)
    return done.ok ? "ok" : done.error
  }
  assert.equal(save(INVOICE.replace("INV", "BILL")), "prefix_used")
  assert.equal(save(INVOICE.replace("prefix: INV", "prefix: ORD")), "invalid_kind")
  assert.equal(save(INVOICE, { statuses: { received: "nope" } }), "invalid_fields")
  assert.equal(save(INVOICE, { fields: { supplier: "nope" } }), "invalid_fields")
  assert.equal(save(INVOICE, { fields: { supplier: "due" } }), "invalid_fields")
  assert.equal(save(INVOICE, undefined, "0".repeat(64)), "conflict")
  assert.equal(readFileSync(join(p.root, FILE), "utf8"), INVOICE)
  assert.equal(getRecord(p.root, loadKinds(p.root).find((k) => k.name === "invoice")!.def!, one.id)!.record.fields.supplier, "Acme")
})

test("a kind is made without a base, and never over one that is there", async () => {
  const p = records()
  const web = await serve(p.root)
  const source = "version: 1\nprefix: TKT\nstatuses: [open, done]\n"
  assert.equal((await call(web, "/api/flow/kinds/ticket", { method: "PUT", body: { source } })).status, 200)
  assert.equal((await call(web, "/api/flow/kinds/ticket", { method: "PUT", body: { source } })).status, 409)
  assert.equal((await call(web, "/api/flow/kinds/import", { method: "PUT", body: { source } })).status, 422)
  assert.equal((await call(web, "/api/flow/kinds/..%2Fflows%2Fx", { method: "PUT", body: { source } })).status, 400)
  assert.equal((await call(web, "/api/flow/kinds/gone")).status, 404)
  const reader = await serve(p.root, false)
  assert.equal((await call(reader, "/api/flow/kinds/other", { method: "PUT", body: { source } })).status, 403)
})

test("what a change breaks elsewhere is said before it is saved", async () => {
  const p = records({ pay: `version: 1\nnodes:\n  set: { type: record, action: create, kind: invoice, title: x, status: approved, fields: { supplier: x } }\n` })
  p.write(".flows/domains/money.yaml", "version: 1\ntitle: Money\nflows: [pay]\nscreens:\n  - { id: due, type: records, kind: invoice, view: calendar, date_field: due_on }\n")
  const web = await serve(p.root)
  const got = (await call(web, "/api/flow/kinds/invoice")).json
  assert.deepEqual([got.mentions.approved, got.mentions.supplier, got.mentions.amount], [["flows/pay.yaml"], ["flows/pay.yaml"], undefined])
  const check = async (source: string) => (await call(web, "/api/flow/kinds/invoice/validate", { method: "POST", body: { source } })).json.problems as { message: string; severity: string }[]
  assert.deepEqual(await check(INVOICE), [])
  const found = await check(INVOICE.replace("supplier:", "vendor:"))
  assert.ok(found.length && found.every((f) => f.severity === "warning") && found.some((f) => /flow "pay" would not be valid/.test(f.message)), JSON.stringify(found))
  assert.ok((await check("version: 1\nprefix: X\n")).some((f) => f.severity === "error"))
  assert.equal(readFileSync(join(p.root, FILE), "utf8"), INVOICE)
})

test("kinds are only written inside the project, and the inbox takes only this shape", () => {
  const p = records()
  mkdirSync(join(p.root, "outside"))
  rmSync(join(p.root, ".flows/kinds"), { recursive: true })
  symlinkSync(join(p.root, "outside"), join(p.root, ".flows/kinds"))
  const done = applyKind(p.root, { type: "kind", kind: "x", source: "version: 1\nprefix: X\nstatuses: [a]\n" }, at)
  assert.equal(!done.ok && done.error, "unsafe_path")
  assert.ok("gesture" in checkGesture({ type: "kind", kind: "x", source: "", moves: { fields: { a: "b" } } }))
  for (const moves of [{ other: {} }, { fields: { a: 1 } }, []]) assert.ok("reason" in checkGesture({ type: "kind", kind: "x", source: "", moves }))
})
