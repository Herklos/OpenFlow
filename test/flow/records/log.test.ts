import assert from "node:assert/strict"
import { appendFileSync, existsSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { applyRecord } from "../../../src/flow/records/gesture.ts"
import { historyOf, MAX_LOG_BYTES, readLog } from "../../../src/flow/records/log.ts"
import { getRecord, listRecords, pickKind, RecordError } from "../../../src/flow/records/store.ts"
import { addNote, createRecord, deleteRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { call, serve } from "../web/helpers.ts"
import { records } from "./fixture.ts"

const path = (root: string, name: string) => join(root, ".flows", "records", "invoice", name)
const types = (root: string, id = "INV-1") => readLog(root, "invoice", id).entries.map((e) => e.type)
const make = (p: ReturnType<typeof records>) => createRecord(p.writer(), "invoice", { fields: { title: "Acme", supplier: "Acme" } })

describe("the history of a record", () => {
  test("has the creation, each change and each note, in order", () => {
    const p = records()
    make(p)
    createRecord(p.writer(), "order", { title: "Desk" })
    const later = p.writer("2026-03-02T00:00:00.000Z", "r-1")
    updateRecord(later, "invoice", "INV-1", { status: "approved", fields: { amount: 12, order: "ORD-1" }, body: "x".repeat(500) })
    updateRecord(later, "invoice", "INV-1", { fields: { supplier: "y".repeat(300), amount: 12 } })
    updateRecord(later, "invoice", "INV-1", { status: "approved" })
    addNote(p.writer("2026-03-03T00:00:00.000Z"), "invoice", "INV-1", "\n  Called, **no** answer\n\n")
    const { entries, problems } = readLog(p.root, "invoice", "INV-1")
    assert.deepEqual(problems, [])
    assert.deepEqual(entries.map((e) => e.type), ["created", "changed", "changed", "note"])
    assert.deepEqual(entries[1], { at: "2026-03-02T00:00:00.000Z", by: "r-1", type: "changed", changes: { status: ["received", "approved"], amount: [null, 12], order: [null, "ORD-1"], body: [null, null] } })
    assert.equal((entries[2]!.changes!.supplier![1] as string).length, 201)
    assert.equal(entries[3]!.text, "  Called, **no** answer")
    const record = getRecord(p.root, pickKind(later.kinds, "invoice"), "INV-1")!.record
    assert.equal(record.updated_at, "2026-03-02T00:00:00.000Z")
    assert.deepEqual(historyOf(record, entries).map((e) => e.type), ["note", "changed", "changed", "created"])
    assert.deepEqual(listRecords(p.root, "invoice").problems, [])
    assert.equal(listRecords(p.root, "invoice").records.length, 1)
  })

  test("a record older than its history still shows when it was made and last changed", () => {
    const p = records()
    p.write(".flows/records/invoice/INV-1.md", "---\ntitle: A\nstatus: received\ncreated_at: 2026-01-01T00:00:00.000Z\nupdated_at: 2026-02-01T00:00:00.000Z\nupdated_by: r-9\nfields:\n  supplier: A\n---\n")
    const record = getRecord(p.root, pickKind(p.writer().kinds, "invoice"), "INV-1")!.record
    assert.deepEqual(historyOf(record, []), [{ at: "2026-02-01T00:00:00.000Z", by: "r-9", type: "changed" }, { at: "2026-01-01T00:00:00.000Z", by: "", type: "created" }])
    addNote(p.writer(), "invoice", "INV-1", "hello")
    assert.deepEqual(historyOf(record, readLog(p.root, "invoice", "INV-1").entries).map((e) => e.type), ["note", "changed", "created"])
  })

  test("a torn line and a line that is no entry are skipped with a warning, and the next entry survives", () => {
    const p = records()
    make(p)
    appendFileSync(path(p.root, "INV-1.log.jsonl"), 'null\n{"at":"2026-03-01T1')
    addNote(p.writer(), "invoice", "INV-1", "after the crash")
    const { entries, problems } = readLog(p.root, "invoice", "INV-1")
    assert.deepEqual(entries.map((e) => e.type), ["created", "note"])
    assert.deepEqual(problems.map((x) => [x.line, x.severity]), [[2, "warning"], [3, "warning"]])
  })

  test("a link or a huge file is neither read nor written, and never stops a change", () => {
    const p = records()
    make(p)
    const log = path(p.root, "INV-1.log.jsonl")
    const target = join(p.root, "elsewhere.txt")
    writeFileSync(target, "mine\n")
    rmSync(log)
    symlinkSync(target, log)
    assert.match(readLog(p.root, "invoice", "INV-1").problems[0]!.message, /is a link/)
    updateRecord(p.writer(), "invoice", "INV-1", { status: "approved" })
    assert.throws(() => addNote(p.writer(), "invoice", "INV-1", "x"), (e) => e instanceof RecordError && e.code === "unsafe_path")
    assert.equal(readFileSync(target, "utf8"), "mine\n")
    rmSync(log)
    writeFileSync(log, "")
    truncateSync(log, MAX_LOG_BYTES + 1)
    assert.match(readLog(p.root, "invoice", "INV-1").problems[0]!.message, /larger than 10 MB/)
    assert.throws(() => addNote(p.writer(), "invoice", "INV-1", "x"), /full/)
  })

  test("goes with the record, and keeps its id while it is left behind", () => {
    const p = records()
    make(p)
    deleteRecord(p.writer(), "invoice", "INV-1")
    assert.equal(existsSync(path(p.root, "INV-1.log.jsonl")), false)
    assert.equal(make(p).id, "INV-1")
    rmSync(path(p.root, "INV-1.md"))
    assert.equal(make(p).id, "INV-2")
    assert.deepEqual(types(p.root), ["created"])
  })

  test("a note needs a text of at most 10,000 characters and a record", () => {
    const p = records()
    make(p)
    for (const [id, text, message] of [["INV-1", "  ", /needs text/], ["INV-1", "a".repeat(10_001), /at most 10000/], ["INV-9", "x", /no record INV-9/]] as const) {
      const answer = applyRecord(p.root, { type: "record", action: "note", kind: "invoice", id, text }, new Date())
      assert.ok(!answer.ok)
      assert.match(answer.message, message)
    }
    assert.deepEqual(types(p.root), ["created"])
  })
})

test("notes over the web need no base, lose nothing, and come back with the changes", async (t) => {
  const p = records({ f: "version: 1\nnodes:\n  s: { type: set, values: { a: 1 } }\n" })
  make(p)
  createRecord(p.writer(), "order", { title: "Desk" })
  updateRecord(p.writer("2026-03-02T00:00:00.000Z"), "invoice", "INV-1", { fields: { order: "ORD-1" } })
  updateRecord(p.writer("2026-03-02T01:00:00.000Z"), "invoice", "INV-1", { fields: { order: null } })
  const host = await startHost({ root: p.root })
  t.after(() => host.close())
  const web = await serve(p.root, true)
  const note = (text: string) => call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "record", action: "note", kind: "invoice", id: "INV-1", text } } })
  const answers = await Promise.all([note("first"), note("second")])
  assert.deepEqual(answers.map((a) => a.status), [200, 200])
  const long = await note("a".repeat(10_001))
  assert.equal(long.status, 422)
  const body = (await call(web, "/api/flow/records/INV-1")).json
  assert.equal(body.history_total, 5)
  assert.deepEqual(body.history.slice(0, 2).map((e: { text: string }) => e.text).sort(), ["first", "second"])
  assert.equal(body.refs["ORD-1"].title, "Desk")
})
