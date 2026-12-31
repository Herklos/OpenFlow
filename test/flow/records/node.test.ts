import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { historyOf, logPath, readLog } from "../../../src/flow/records/log.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { addNote, addToRecord, updateRecord, upsertRecord } from "../../../src/flow/records/write.ts"
import { readEvents, readRun, verifyRun } from "../../../src/flow/run/index.ts"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import { finished, start } from "../run/helpers.ts"
import { records } from "./fixture.ts"

const FLOW = `version: 1
inputs: { items: { type: json, default: [ { name: A, amount: 5 }, { name: B, amount: 50 } ] } }
nodes:
  order: { type: record, action: create, kind: order, fields: { title: Desk, total: 5 } }
  save:
    type: record
    action: create
    kind: invoice
    for_each: { items: inputs.items }
    fields: { title: "{{ item.name }}", supplier: "{{ item.name }}", amount: "{{ item.amount }}", order: "{{ nodes.order.output.id }}" }
    body: "From {{ run.id }}"
  big: { type: record, action: find, kind: invoice, where: "record.amount > 10", sort: -amount }
  pay: { type: record, action: update, kind: invoice, record: "{{ nodes.big.output[0].id }}", fields: { status: approved } }
  read: { type: record, action: get, kind: invoice, record: "{{ nodes.pay.output.id }}" }
  none: { type: record, action: get, kind: invoice, record: INV-99 }
  drop: { type: record, action: delete, kind: invoice, record: INV-1 }
edges:
  - order -> save -> big -> pay -> read -> none -> drop
outputs: { read: nodes.read.output.status, none: nodes.none.output, dropped: nodes.drop.output.deleted }
`

describe("record nodes", () => {
  test("create, find, update, get and delete, written as the run", async () => {
    const p = records({ f: FLOW })
    const engine = await p.engine()
    const id = await start(engine, "f")
    const run = await finished(engine, id)
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(run.outputs, { read: "approved", none: null, dropped: true })
    const { records: left } = listRecords(p.root, "invoice")
    assert.deepEqual(left.map((r) => [r.id, r.title, r.fields.amount, r.status, r.updated_by, r.body]), [["INV-2", "B", 50, "approved", id, `From ${id}`]])
  })

  test("add changes a number once for one run, node and item, also when run again", async () => {
    const flow = `version: 1
nodes:
  make: { type: record, action: create, kind: order, fields: { title: Desk, total: 10 } }
  take: { type: record, action: update, kind: order, record: "{{ nodes.make.output.id }}", for_each: { items: "[-3, 0.1, 0.2]", max_parallel: 1 }, add: { total: "{{ item }}" } }
  end: { type: record, action: get, kind: order, record: "{{ nodes.make.output.id }}" }
edges: [make -> take, take -> end]
outputs: { total: nodes.end.output.fields.total }
`
    const p = records({ f: flow })
    const engine = await p.engine()
    const id = await start(engine, "f")
    const run = await finished(engine, id)
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.equal(run.outputs!.total, 7.3)
    const kinds = loadKinds(p.root)
    const writer = { root: p.root, kinds, by: id, now: new Date() }
    const again = { source: { run: id, node: "take", index: 0, visit: 1 }, since: 1, note: () => {} }
    assert.equal(addToRecord(writer, "order", "ORD-1", { total: -3 }, { fields: {} }, again).fields.total, 7.3)
    // The history was lost in a crash: what the node noted before it wrote says it is done.
    rmSync(logPath(p.root, "order", "ORD-1"))
    const mark = JSON.parse(readFileSync(join(p.root, ".flows/runs", id, "nodes/take/1.0/add.json"), "utf8"))
    assert.equal(addToRecord(writer, "order", "ORD-1", { total: -3 }, { fields: {} }, { ...again, mark }).fields.total, 7.3)
    assert.equal(addToRecord(writer, "order", "ORD-1", { total: -3 }, { fields: {} }, { ...again, source: { ...again.source, index: 5 } }).fields.total, 4.3)
    const wrong = records({ f: flow.replace('add: { total:', 'add: { title:') })
    assert.match(loadFlows(wrong.root, loadConfig(wrong.root).config)[0]!.problems.map((x) => x.message).join(), /`add` takes number fields/)
  })

  test("a create that wrote its file before the host died does not make a second record", async () => {
    const p = records({ f: FLOW })
    const first = await p.engine()
    const id = await start(first, "f")
    await finished(first, id)
    await first.close()
    // As if the host died between writing the files and writing that the second node ended.
    rmSync(join(p.root, ".flows", "records"), { recursive: true })
    const journal = join(p.root, ".flows", "runs", id, "events.ndjson")
    const lines = readFileSync(journal, "utf8").trim().split("\n")
    const cut = readEvents(p.root, id).findIndex((e) => e.type === "attempt_started" && e.data.node === "save")
    writeFileSync(journal, `${lines.slice(0, cut + 1).join("\n")}\n`)
    p.write(".flows/records/order/ORD-1.md", "---\ntitle: Desk\nstatus: open\nfields: {}\n---\n")
    p.write(".flows/records/invoice/INV-1.md", `---\ntitle: A\nstatus: received\nsource:\n  run: ${id}\n  node: save\n  index: 0\n  visit: 1\nfields:\n  supplier: A\n  amount: 5\n---\n`)
    const second = await p.engine()
    const run = await finished(second, id)
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.equal(verifyRun(p.root, id).ok, true)
    assert.equal(readRun(p.root, id)!.nodes.save!.attempts.filter((a) => a.status === "interrupted").length, 1)
    assert.deepEqual(readdirSync(join(p.root, ".flows", "records", "invoice")), ["INV-2.log.jsonl", "INV-2.md"], "INV-1 was found, then dropped by the flow")
    assert.deepEqual((run.nodes.save!.output as { id: string }[]).map((r) => r.id), ["INV-1", "INV-2"])
  })

  test("a value that does not fit fails the node without retrying", async () => {
    const p = records({ f: `version: 1\nnodes:\n  a: { type: record, action: create, kind: invoice, retry: { max: 2 }, fields: { title: x, supplier: s, amount: "{{ run.id }}" } }\n` })
    const engine = await p.engine()
    const run = await finished(engine, await start(engine, "f"))
    assert.equal(run.status, "failed")
    assert.equal(run.error!.code, "invalid_fields")
    assert.match(run.error!.message, /"amount" must be a number/)
    assert.equal(run.nodes.a!.attempts.length, 1)
  })

  test("validation names the kind, the field and the key", () => {
    const p = records({ f: `version: 1
nodes:
  a: { type: record, action: create, kind: invoce }
  b: { type: record, action: create, kind: invoice, fields: { amont: 1 }, where: "true" }
  c: { type: record, action: update, kind: invoice, fields: { status: lost, amount: many } }
  d: { type: record, action: find, kind: invoice, where: "record.amout > 1", sort: nope }
  e: { type: set, values: { x: "{{ record.id }}" } }
` })
    const [flow] = loadFlows(p.root, loadConfig(p.root).config)
    const text = flow!.problems.map((x) => `${x.path}: ${x.message}`).join("\n")
    for (const expected of [
      /nodes\.a\.kind: unknown kind "invoce".*invoice/, /nodes\.b\.fields\.amont: .*no field "amont"/, /nodes\.b\.where: .*does not use "where"/,
      /nodes\.b\.fields: .*requires the field "supplier"/, /nodes\.b\.fields: a new record needs a title/, /nodes\.c\.record: .*needs `record`/,
      /nodes\.c\.fields\.status: not a status of invoice/, /nodes\.c\.fields\.amount: must be a number/, /nodes\.d\.where: no field "amout"/,
      /nodes\.d\.sort: cannot sort by "nope"/, /"record" exists only/,
    ]) assert.match(text, expected)
    assert.ok(flow!.problems.every((x) => x.line !== undefined))
  })

  test("openflow test reads and writes copies of the records only", async () => {
    const p = records({ f: FLOW })
    p.write(".flows/records/invoice/INV-1.md", "---\ntitle: Old\nstatus: received\nfields:\n  supplier: Old\n  amount: 100\n---\n")
    p.write(".flows/tests/f.yaml", `version: 1
cases:
  - name: faked by default
    inputs: {}
    expect: { status: succeeded }
  - name: for real on a copy
    nodes:
      order: [ { run: true } ]
      save: [ { run: true } ]
      big: [ { run: true } ]
      pay: [ { run: true } ]
      read: [ { run: true } ]
      drop: [ { run: true } ]
    expect: { status: succeeded, outputs: { read: approved, dropped: true } }
`)
    const snapshot = () => readdirSync(join(p.root, ".flows"), { recursive: true }).map(String).filter((f) => f.startsWith("records"))
      .map((f) => { try { return `${f} ${createHash("sha256").update(readFileSync(join(p.root, ".flows", f))).digest("hex")}` } catch { return f } }).sort()
    const before = snapshot()
    const result = await testFlow(p.root, "f", validFlows(p.root))
    assert.deepEqual(result.problems, [])
    assert.deepEqual(result.cases.map((c) => [c.name, c.ok, c.trouble, c.difference]), [["faked by default", true, undefined, undefined], ["for real on a copy", true, undefined, undefined]])
    assert.deepEqual(snapshot(), before)
  })
})

describe("record create across retries and loops", () => {
  const AGAIN = (fail: string) => `version: 1
inputs: { n: { type: string, default: A } }
nodes:
  save: { type: record, action: create, kind: invoice, fields: { title: "{{ inputs.n }}", supplier: S, amount: "{{ save_count }}" } }
  check: { type: script, run: "${fail}", sandbox: false }
edges: [ save -> check ]
`.replace('"{{ save_count }}"', "5")

  test("a retry from above updates the record the run made", async () => {
    const p = records({ f: AGAIN("test -f ok") })
    const engine = await p.engine()
    const id = await start(engine, "f")
    assert.equal((await finished(engine, id)).status, "failed")
    p.write(".flows/records/invoice/INV-1.md", readFileSync(join(p.root, ".flows", "records", "invoice", "INV-1.md"), "utf8").replace("status: received", "status: approved"))
    p.write("ok", "")
    assert.ok((await engine.apply({ type: "retry", run: id, node: "save" })).ok)
    const run = await finished(engine, id)
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(listRecords(p.root, "invoice").records.map((r) => [r.id, r.status]), [["INV-1", "approved"]])
    assert.equal(run.nodes.save!.visit, 2)
  })

  test("each round of a loop of the flow makes its own record", async () => {
    const p = records({ f: `version: 1
nodes:
  save: { type: record, action: create, kind: invoice, fields: { title: x, supplier: s } }
  check: { type: script, run: "test $(cat n 2>/dev/null || echo 0) -ge 1 || { echo 1 > n; exit 1; }", sandbox: false }
edges:
  - save -> check
  - { from: check, to: save, on: failure, loop: 2 }
` })
    const engine = await p.engine()
    const run = await finished(engine, await start(engine, "f"))
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.equal(listRecords(p.root, "invoice").records.length, 2)
  })
})

test("get with required fails on a missing record", async () => {
  const p = records({ f: "version: 1\nnodes:\n  one: { type: record, action: get, kind: invoice, record: INV-7, required: true }\n" })
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "f"))
  assert.deepEqual([run.status, run.error?.code, run.error?.message], ["failed", "unknown_record", 'there is no invoice "INV-7": check the id'])
})

const NOTING = `version: 1
nodes:
  order: { type: record, action: create, kind: order, fields: { title: Desk } }
  say: { type: record, action: note, kind: order, record: "{{ nodes.order.output.id }}", text: "Made by {{ run.id }}" }
edges:
  - order -> say
outputs: { title: nodes.say.output.title }
`

describe("the note action", () => {
  test("writes a note as the run, once for a node and item however often it runs", async () => {
    const p = records({ f: NOTING })
    const engine = await p.engine()
    const id = await start(engine, "f")
    const run = await finished(engine, id)
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(run.outputs, { title: "Desk" })
    const notes = () => readLog(p.root, "order", "ORD-1").entries.filter((e) => e.type === "note")
    assert.deepEqual(notes().map((e) => [e.by, e.text, e.source]), [[id, `Made by ${id}`, { run: id, node: "say", visit: 1 }]])
    const source = { run: id, node: "say", visit: 1 }
    addNote(p.writer(), "order", "ORD-1", "other words, same visit", source)
    addNote(p.writer(), "order", "ORD-1", `Made by ${id}`, { ...source, visit: 2 }, 1)
    assert.equal(notes().length, 1)
    addNote(p.writer(), "order", "ORD-1", "a later round", { ...source, visit: 2 }, 2)
    assert.equal(notes().length, 2)
  })

  test("is checked when the flow is loaded, and in a test run with real records", async () => {
    const p = records({ f: NOTING, bad: "version: 1\nnodes:\n  a: { type: record, action: note, kind: order, record: ORD-1 }\n  b: { type: record, action: get, kind: order, record: ORD-1, text: x }\n" })
    const bad = loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "bad")!
    const said = bad.problems.map((x) => x.message).join("\n")
    assert.match(said, /`note` needs `text`/)
    assert.match(said, /`get` does not use "text"/)
    p.write(".flows/tests/f.yaml", "version: 1\ncases:\n  - name: notes\n    expect: { records: { order: [ { title: Desk } ] }, outputs: { title: Desk } }\n  - name: mocked\n    expect: { status: succeeded }\n")
    const report = await testFlow(p.root, "f", validFlows(p.root))
    assert.deepEqual(report.problems, [])
    assert.deepEqual(report.cases.map((c) => [c.name, c.ok, c.trouble, c.difference]), [["notes", true, undefined, undefined], ["mocked", true, undefined, undefined]])
  })
})

describe("record create with a key", () => {
  const KEYED = `version: 1
inputs: { rows: { type: json, default: [ { name: A, amount: 7 }, { name: b, amount: 8 }, { name: B, amount: 9 } ] } }
nodes:
  save:
    type: record
    action: create
    kind: invoice
    key: supplier
    for_each: { items: inputs.rows, max_parallel: 1 }
    fields: { title: "{{ item.name }}", supplier: "{{ item.name }}", amount: "{{ item.amount }}" }
outputs: { created: "pluck(nodes.save.output, 'created')" }
`
  test("updates the record with the same value and says which it did", async () => {
    const p = records({ f: KEYED })
    p.write(".flows/records/invoice/INV-1.md", "---\ntitle: Old\nstatus: approved\nfields:\n  supplier: a\n  amount: 1\n---\n")
    const engine = await p.engine()
    const run = await finished(engine, await start(engine, "f"))
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(run.outputs, { created: [false, true, false] })
    const left = listRecords(p.root, "invoice").records
    assert.deepEqual(left.map((r) => [r.id, r.title, r.status, r.fields.supplier, r.fields.amount]), [["INV-1", "A", "approved", "a", 7], ["INV-2", "B", "received", "b", 9]])
  })

  test("needs a key that fields gives, and a value in it", async () => {
    const p = records({ f: KEYED.replace("key: supplier", "key: suplier"), g: KEYED.replace("{{ item.name }}\", amount", "{{ item.none }}\", amount") })
    const loaded = loadFlows(p.root, loadConfig(p.root).config)
    assert.match(loaded.find((f) => f.name === "f")!.problems[0]!.message, /did you mean.*supplier/)
    const engine = await p.engine()
    const run = await finished(engine, await start(engine, "g"))
    assert.match(JSON.stringify(run), /key \\+"supplier\\+" is empty/)
  })
})

describe("record create with a key and where", () => {
  const ALERT = `version: 1
inputs: { text: { type: string } }
nodes:
  save:
    type: record
    action: create
    kind: invoice
    key: supplier
    where: record.status != 'paid'
    fields: { title: "{{ inputs.text }}", supplier: "{{ gist(inputs.text) }}" }
outputs: { id: nodes.save.output.id, created: nodes.save.output.created }
`
  const closed = "---\ntitle: Old\nstatus: paid\nfields:\n  supplier: disk full on db-1\n---\n"

  test("leaves a closed record alone, and two runs at the same moment make one record", async () => {
    const p = records({ f: ALERT })
    p.write(".flows/records/invoice/INV-1.md", closed)
    const engine = await p.engine()
    const ids = await Promise.all(["Disk 91% full on db-1", "Disk 94% full on DB-1"].map((text) => start(engine, "f", { text })))
    const done = await Promise.all(ids.map((id) => finished(engine, id)))
    assert.deepEqual(done.map((run) => run.outputs!.id), ["INV-2", "INV-2"], JSON.stringify(done[0]!.error))
    assert.deepEqual(done.map((run) => run.outputs!.created).sort(), [false, true])
    assert.equal(readFileSync(join(p.root, ".flows/records/invoice/INV-1.md"), "utf8"), closed)
  })

  test("a node run again takes what it made or joined, also when that no longer fits", () => {
    const p = records()
    const only = { where: "record.status != 'paid' && item == 1", scope: { item: 1 } }
    const save = (run: string, visit = 1, via?: string) => upsertRecord(p.writer(), "invoice", "supplier", { fields: { title: "t", supplier: "a" } }, { run, node: "save", visit, ...(via ? { via } : {}) }, 1, only)
    const close = (id: string) => updateRecord(p.writer(), "invoice", id, { status: "paid" })
    assert.deepEqual([save("r1").record.id, save("r2", 1, "parent/call.@1").record.id], ["INV-1", "INV-1"])
    close("INV-1")
    assert.equal(save("r1").record.id, "INV-1", "made, run again after a crash")
    // A retry of the parent calls a new run, which has the same way to it.
    assert.deepEqual([save("r3", 1, "parent/call.@1").record.id, save("r3", 1, "parent/call.@1").created], ["INV-1", false])
    assert.equal(save("r4").record.id, "INV-2")
    assert.equal(save("r5").record.id, "INV-2")
    close("INV-2")
    assert.equal(save("r5", 2).record.id, "INV-2", "joined, run again by retry")
    assert.equal(listRecords(p.root, "invoice").records.length, 2)
    assert.doesNotMatch(JSON.stringify(historyOf(listRecords(p.root, "invoice").records[0]!, readLog(p.root, "invoice", "INV-1").entries)), /joined/)
    assert.equal(readLog(p.root, "invoice", "INV-1").problems.length, 0)
  })

  test("`where` needs `key`, and is checked as that of `find`", () => {
    const p = records({ f: ALERT.replace("    key: supplier\n", ""), g: ALERT.replace("record.status", "record.stauts") })
    const said = (name: string) => loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === name)!.problems.map((x) => `${x.path}: ${x.message}`).join()
    assert.match(said("f"), /nodes\.save\.where: `create` does not use "where" without `key`/)
    assert.match(said("g"), /no field "stauts" in invoice, did you mean "status"/)
  })
})
