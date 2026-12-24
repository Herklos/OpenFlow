import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { INVOICE, ORDER, records } from "./fixture.ts"

function cli(t: Parameters<typeof cliProject>[0]) {
  const p = cliProject(t, {})
  p.write(".flows/kinds/invoice.yaml", INVOICE)
  p.write(".flows/kinds/order.yaml", ORDER)
  const run = (code: number, ...args: string[]) => {
    const done = p.cli(args)
    assert.equal(done.code, code, done.err + done.out)
    return done.out + done.err
  }
  const read = (kind = "invoice") => listRecords(p.root, kind).records
  return { ...p, run, read }
}

test("import shows each row, writes nothing while one is refused, and repeats by --key", (t) => {
  const p = cli(t)
  p.write("in.csv", "\ufeffTitle;Supplier name;amount;paid_in_cash;colour\nJan;Acme;1.234,50;yes;red\nFeb;Acme;lots;no;red\nMar;;3;;\n")
  const args = ["records", "import", "in.csv", "--kind", "invoice", "--map", "Supplier name=supplier"]
  const refused = p.run(1, ...args)
  assert.match(refused, /left out, no field of invoice: colour/)
  assert.match(refused, /row 2 +create +Jan/)
  assert.match(refused, /row 3 +refused: Feb: amount: "lots" is not a number/)
  assert.match(refused, /row 4 +refused: Mar: supplier is required/)
  assert.match(refused, /nothing was written/)
  assert.equal(p.read().length, 0)
  assert.match(p.run(0, ...args, "--skip-invalid", "--dry-run"), /dry run/)
  assert.equal(p.read().length, 0)
  assert.match(p.run(0, ...args, "--skip-invalid", "--key", "title"), /written: 1 created/)
  assert.deepEqual(p.read().map((r) => [r.title, r.fields.amount, r.fields.paid_in_cash, r.status]), [["Jan", 1234.5, true, "received"]])
  p.write("in.csv", "title,supplier,amount,status\nJan,Acme,99,approved\nApr,Acme,1,\n")
  const second = p.run(0, "records", "import", "in.csv", "--kind", "invoice", "--key", "title")
  assert.match(second, /update +INV-1 +amount: 1234.5 -> 99, status: received -> approved/)
  assert.match(second, /written: 1 created, 1 changed/)
  assert.match(p.run(1, "records", "import", "in.csv", "--kind", "invoice", "--key", "nope"), /cannot match by "nope"/)
})

test("export then import with --key gives no change", (t) => {
  const p = cli(t)
  p.run(0, "record", "new", "order", "title=Desk; \"oak\"", "total=-4")
  p.run(0, "record", "new", "invoice", "title==SUM(A1)", "supplier=@acme", "amount=12.5", "paid_in_cash=false", "order=ORD-1", "--body", "line one\nline, two\n\n\tindented\n")
  p.run(0, "record", "new", "invoice", "title=Empty", "supplier=a")
  const before = () => ["invoice/INV-1", "invoice/INV-2", "order/ORD-1"].map((id) => readFileSync(join(p.root, ".flows", "records", `${id}.md`), "utf8"))
  const files = before()
  for (const [kind, format] of [["invoice", "csv"], ["invoice", "json"], ["order", "csv"]] as const) {
    const out = p.run(0, "records", "export", kind, "--format", format)
    if (format === "csv" && kind === "invoice") assert.match(out, /INV-1,'=SUM\(A1\),received,'@acme,12\.5/)
    p.write(`back.${format}`, out)
    for (const key of ["id", "title"]) assert.match(p.run(0, "records", "import", `back.${format}`, "--kind", kind, "--key", key), /0 to create, 0 to change, \d unchanged, 0 refused/)
  }
  assert.deepEqual(before(), files)
  assert.match(p.run(1, "records", "export"), /name one \(invoice, order\)/)
  assert.equal(JSON.parse(p.run(0, "records", "export", "--format", "json")).length, 3)
})

test("an import while a host runs goes through the host", async (t) => {
  const p = cli(t)
  const host = await startHost({ root: p.root, config: () => loadConfig(p.root).config, log: () => {} })
  t.after(() => host.close())
  p.write("in.json", JSON.stringify([{ title: "A", total: 1 }, { title: "B", total: 2 }]))
  const child = p.start(["records", "import", "in.json", "--kind", "order"])
  const code = await new Promise((done) => child.child.once("exit", done))
  assert.equal(code, 0, child.output.text)
  assert.match(child.output.text, /written: 2 created/)
  assert.equal(p.read("order").length, 2)
})

test("the page imports in two steps", async () => {
  const p = records()
  createRecord(p.writer(), "order", { title: "Desk", fields: { total: 1 } })
  const web = await serve(p.root)
  const post = (body: object) => call(web, "/api/flow/records/import", { method: "POST", body })
  const asked = { kind: "order", format: "csv", text: "title,total\nDesk,2\nChair,3\n", key: "title" }
  const plan = await post(asked)
  assert.equal(plan.status, 200, plan.body)
  assert.deepEqual(plan.json.rows.map((r: { action: string }) => r.action), ["update", "create"])
  assert.equal(listRecords(p.root, "order").records.length, 1)
  createRecord(p.writer(), "order", { title: "Chair" })
  assert.equal((await post({ ...asked, confirm: plan.json.token })).status, 409)
  const again = await post(asked)
  const done = await post({ ...asked, confirm: again.json.token })
  assert.equal(done.status, 200, done.body)
  assert.deepEqual(done.json.done.updated, ["ORD-1", "ORD-2"])
  assert.equal((await post({ kind: "nope", format: "csv", text: "" })).status, 422)
  assert.equal((await post({ kind: "order", format: "csv", text: 'title\n"x' })).status, 422)
  const readOnly = await serve(p.root, false)
  assert.equal((await call(readOnly, "/api/flow/records/import", { method: "POST", body: { ...asked, confirm: "x" } })).status, 403)
})

test("without a title column the first text field names the record, else the refusal says what to map", (t) => {
  const p = cli(t)
  p.write(".flows/kinds/person.yaml", "version: 1\nprefix: PER\nstatuses: [ { id: a } ]\nfields:\n  age: { type: number, title: Age in years }\n  who: { type: string, title: Full name }\n")
  p.write("in.csv", "Age in years,Full name\n3,Ada\nx,Bo\n")
  const out = p.run(0, "records", "import", "in.csv", "--kind", "person", "--skip-invalid")
  assert.match(out, /row 2 +create +Ada/)
  assert.match(out, /row 3 +refused: Bo: Age in years: "x" is not a number/)
  assert.deepEqual(p.read("person").map((r) => r.title), ["Ada"])
  p.write("n.csv", "Age in years\n3\n")
  assert.match(p.run(1, "records", "import", "n.csv", "--kind", "person"), /a new record needs a title: --map "Age in years=title"/)
})
