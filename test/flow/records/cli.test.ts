import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { MAIN, project } from "../cli/helpers.ts"
import { INVOICE, ORDER } from "./fixture.ts"

const FILES = (write: (path: string, text: string) => void) => {
  write(".flows/kinds/invoice.yaml", INVOICE)
  write(".flows/kinds/order.yaml", ORDER)
}

test("kinds, record new, set, show, records, search, check and delete", (t) => {
  const p = project(t, {})
  FILES(p.write)
  const ok = (...args: string[]) => {
    const done = p.cli(args)
    assert.equal(done.code, 0, done.err + done.out)
    return done.out
  }
  assert.match(ok("kinds"), /invoice +INV-n +0 records +Invoices\n +status: received, approved, paid\n +fields: supplier \(string, required\)/)
  assert.match(ok("records"), /no records yet/)
  assert.match(ok("record", "new", "order", "title=Desk", "total=40"), /created ORD-1 \(\.flows\/records\/order\/ORD-1\.md\)/)
  assert.match(ok("record", "new", "invoice", "title=Acme March", "supplier=Acme", "amount=12.5", "paid_in_cash=false", "order=ORD-1", "--body", "Two chairs"), /created INV-1/)
  assert.match(ok("record", "set", "INV-1", "amount=13", "--status", "approved"), /updated INV-1/)
  const shown = ok("record", "INV-1")
  assert.match(shown, /status: approved[\s\S]*amount: 13[\s\S]*paid_in_cash: false[\s\S]*Two chairs/)
  assert.match(ok("record", "ORD-1"), /linked from INV-1 \(order\): Acme March/)
  assert.match(ok("records", "invoice", "--where", "record.amount > 10", "--sort", "-amount"), /INV-1 +approved +Acme March/)
  assert.equal(JSON.parse(ok("records", "--json")).length, 2)
  assert.match(ok("search", "chairs"), /INV-1/)
  assert.match(ok("search", "no-such-run-or-record"), /nothing has/)
  assert.match(ok("records", "check"), /2 records checked, all fit their kinds/)
  assert.match(ok("record", "note", "inv-1", "Called, no answer"), /added a note to INV-1/)
  assert.match(ok("record", "log", "INV-1"), /owner  note\n    Called, no answer\n.*status from received to approved.*\n.*created/)
  assert.equal(JSON.parse(ok("record", "log", "INV-1", "--json")).history.length, 3)
  assert.equal(p.cli(["record", "note", "INV-1"]).code, 1)
  assert.match(p.cli(["record", "note", "INV-9", "x"]).err, /no record INV-9/)
  assert.match(ok("validate"), /kind invoice: ok/)

  const hash = /hash: (\w+)/.exec(shown)![1]!
  ok("record", "set", "INV-1", "amount=14")
  const stale = p.cli(["record", "set", "INV-1", "amount=15", "--base", hash])
  assert.equal(stale.code, 1)
  assert.match(stale.err, /changed since you saw it.*amount 14.*Nothing was written/)

  for (const [args, message] of [
    [["record", "new", "invoce", "title=x"], /did you mean.*invoice|no kind "invoce"/],
    [["record", "set", "INV-1", "amount=lots"], /"amount" must be a number/],
    [["record", "set", "INV-9", "amount=1"], /no record INV-9/],
    [["record", "delete", "ORD-1"], /linked from INV-1/],
    [["records", "--where", "record.amout > 1"], /no field "amout"/],
    [["record", "INV-../../x"], /no record/],
  ] as const) {
    const done = p.cli([...args])
    assert.equal(done.code, 1, args.join(" "))
    assert.match(done.err, message)
  }

  p.write(".flows/records/invoice/INV-7.md", "not a record\n")
  const listed = p.cli(["records"])
  assert.match(listed.out, /INV-1/)
  assert.match(listed.err, /INV-7\.md:1:1: error/)
  assert.equal(p.cli(["records", "check"]).code, 1)
  assert.match(ok("record", "delete", "INV-1"), /deleted INV-1/)
})

/** Many commands at once, without blocking the loop the way spawnSync does. */
function start(cwd: string, args: string[]) {
  const child = spawn(process.execPath, [MAIN, ...args], { cwd })
  let output = ""
  child.stdout.on("data", (chunk) => { output += chunk })
  child.stderr.on("data", (chunk) => { output += chunk })
  return new Promise<{ code: number | null; output: string }>((done) => child.on("close", (code) => done({ code, output })))
}

async function crowd(root: string) {
  const made = await Promise.all(Array.from({ length: 6 }, (_, i) => start(root, ["record", "new", "order", `title=n${i}`])))
  for (const one of made) assert.equal(one.code, 0, one.output)
  const ids = readdirSync(join(root, ".flows", "records", "order")).filter((name) => name.endsWith(".md")).sort()
  assert.deepEqual(ids, ["ORD-1.md", "ORD-2.md", "ORD-3.md", "ORD-4.md", "ORD-5.md", "ORD-6.md"])
  const set = await Promise.all([["total=1"], ["--status", "closed"], ["title=renamed"]].map((change) => start(root, ["record", "set", "ORD-1", ...change])))
  for (const one of set) assert.equal(one.code, 0, one.output)
  const text = readFileSync(join(root, ".flows", "records", "order", "ORD-1.md"), "utf8")
  for (const part of [/title: renamed/, /status: closed/, /total: 1/]) assert.match(text, part)
}

test("commands at the same moment take different ids and lose no update", async (t) => {
  const p = project(t, {})
  FILES(p.write)
  await crowd(p.root)
})

test("commands beside a running host go through it", async (t) => {
  const p = project(t, {})
  FILES(p.write)
  await p.up()
  await crowd(p.root)
  assert.equal(readdirSync(join(p.root, ".flows", "inbox", "results")).length, 9, "the host applied every change")
})

test("search finds a run by its title", (t) => {
  const p = project(t, { say: "version: 1\ninputs: { what: { type: string, required: true } }\nnodes:\n  a: { type: set, values: {} }\n" })
  const run = (...args: string[]) => p.cli(args)
  assert.equal(run("run", "say", "what=Purple chairs").code, 0)
  assert.match(run("search", "purple").out, /^r-\S+\s+succeeded\s+say\s+Purple chairs\n$/)
})

test("kinds names the format of a field, with its unit", (t) => {
  const p = project(t, {})
  const write = p.write
  const ok = (...args: string[]) => p.cli(args).out
  write(".flows/kinds/loan.yaml", "version: 1\nprefix: LOAN\nstatuses: [ { id: open } ]\nfields:\n  due: { type: string, format: date }\n  fee: { type: number, format: money, unit: EUR }\n")
  assert.match(ok("kinds"), /fields: due \(date\), fee \(money EUR\)/)
})

test("a deadline with a time still takes the plain day a record made before it holds", (t) => {
  const p = project(t, {})
  p.write(".flows/kinds/ask.yaml", "version: 1\nprefix: ASK\nstatuses: [open]\nfields:\n  by: { type: string, format: datetime, deadline: true }\n  at: { type: string, format: datetime }\n")
  assert.equal(p.cli(["record", "new", "ask", "title=Old", "by=2026-03-02"]).code, 0)
  assert.equal(p.cli(["record", "new", "ask", "title=New", "by=2026-03-02T11:00:00+01:00"]).code, 0)
  assert.match(p.cli(["records", "check"]).out, /2 records checked, all fit their kinds/)
  assert.notEqual(p.cli(["record", "set", "ASK-1", "at=2026-03-02"]).code, 0)
  assert.notEqual(p.cli(["record", "set", "ASK-1", "by=soon"]).code, 0)
})
