import assert from "node:assert/strict"
import { appendFileSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { describe, test } from "node:test"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { historyOf, logPath, readLog } from "../../../src/flow/records/log.ts"
import { duplicates, normalName } from "../../../src/flow/records/merge/duplicates.ts"
import { applyMerge, mergeRecords } from "../../../src/flow/records/merge/apply.ts"
import { mergedFile } from "../../../src/flow/records/merge/merged.ts"
import { planMerge } from "../../../src/flow/records/merge/plan.ts"
import { getRecord, listRecords, pickKind, recordPath } from "../../../src/flow/records/store.ts"
import { addToRecord, createRecord, deleteRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { forget, planForget } from "../../../src/flow/privacy/forget.ts"
import { handleMerge } from "../../../src/flow/records/merge/web.ts"
import { readGesture } from "../../../src/flow/web/writes.ts"
import { project } from "../cli/helpers.ts"

const PERSON = `version: 1
prefix: CON
title_field: name
personal: [body]
statuses: [ active, gone ]
fields:
  name: { type: string, personal: true }
  email: { type: string, personal: true }
  phone: { type: string, personal: true }
  visits: { type: number }
  manager: { type: link, kind: contact }
`

const CASE = `version: 1
prefix: CASE
statuses: [ open ]
fields:
  person: { type: link, kind: contact }
  others: { type: link, kind: contact, many: true }
`

const NOW = new Date("2026-02-28T10:00:00.000Z")

function people(t: Parameters<typeof project>[0]) {
  const p = project(t, {}, [])
  p.write(".flows/kinds/contact.yaml", PERSON)
  p.write(".flows/kinds/case.yaml", CASE)
  const writer = () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: NOW })
  createRecord(writer(), "contact", { fields: { name: "Zoé Durand", email: "zoe@example.org" } })
  createRecord(writer(), "contact", { fields: { name: "Durand, Zoe", email: "zd@example.net", phone: "+33 6 12 34 56 78", visits: 4, manager: "CON-1" }, body: "Prefers letters in the morning post." })
  createRecord(writer(), "case", { title: "leak", fields: { person: "CON-2", others: ["CON-1", "CON-2"] } })
  const get = (id: string) => getRecord(p.root, pickKind(loadKinds(p.root), id.startsWith("CON") ? "contact" : "case"), id)?.record
  return { ...p, writer, get }
}

describe("records duplicates", () => {
  test("pairs with the same email, phone or name, accents, case and order aside", (t) => {
    const p = people(t)
    assert.equal(normalName("Durand, Zoé"), normalName("zoe  DURAND"))
    createRecord(p.writer(), "contact", { fields: { name: "Someone", phone: "0033 6 12 34 56 78", email: "ZOE@example.org " } })
    assert.deepEqual(duplicates(p.root, loadKinds(p.root)).map((d) => [d.keep.id, d.gone.id, d.same.join()]),
      [["CON-1", "CON-2", "name"], ["CON-1", "CON-3", "email"], ["CON-2", "CON-3", "phone"]])
    // Two cases with one title are not two of a person, unless that kind is asked for.
    createRecord(p.writer(), "case", { title: "Leak" })
    assert.equal(duplicates(p.root, loadKinds(p.root), "case").length, 1)
  })
})

describe("records merge", () => {
  test("says what stays, fills what is empty, turns the links and leads the old id on", (t) => {
    const p = people(t)
    const plan = planMerge(p.root, "CON-1", "CON-2")
    assert.deepEqual(plan.fields.map((r) => [r.name, r.stays, r.from]).filter(([name]) => name !== "status"), [
      ["title", "Zoé Durand", "keep"], ["name", "Zoé Durand", "keep"], ["email", "zoe@example.org", "keep"],
      ["phone", "+33 6 12 34 56 78", "gone"], ["visits", 4, "gone"], ["body", "Prefers letters in the morning post.", "gone"],
    ])
    assert.deepEqual(plan.links.map((l) => `${l.id} ${l.field}`), ["CASE-1 person", "CASE-1 others"])
    mergeRecords(p.writer(), "CON-1", "CON-2", plan.plan)
    const kept = p.get("CON-1")!
    assert.deepEqual([kept.fields.phone, kept.fields.visits, kept.fields.email, kept.fields.manager], ["+33 6 12 34 56 78", 4, "zoe@example.org", undefined])
    assert.deepEqual([p.get("CASE-1")!.fields.person, p.get("CASE-1")!.fields.others], ["CON-1", ["CON-1"]])
    assert.equal(existsSync(recordPath(p.root, "contact", "CON-2")), false)
    assert.equal(p.get("CON-2")!.id, "CON-1")
    // A run that still holds the old id writes to the record it went into, and links to it.
    assert.equal(updateRecord(p.writer(), "contact", "CON-2", { fields: { visits: 5 } }).id, "CON-1")
    assert.equal(createRecord(p.writer(), "case", { title: "late", fields: { person: "CON-2" } }).fields.person, "CON-1")
    // Deleting the old id does not take the kept record, and the id is not given again.
    assert.throws(() => deleteRecord(p.writer(), "contact", "CON-2"), { code: "merged", message: /merged into CON-1/ })
    assert.equal(createRecord(p.writer(), "contact", { fields: { name: "New" } }).id, "CON-3")
    const history = historyOf(kept, readLog(p.root, "contact", "CON-1").entries)
    assert.deepEqual(history.find((e) => e.changes?.email)?.changes?.email, ["zd@example.net", "zoe@example.org"])
    assert.throws(() => planMerge(p.root, "CON-1", "CON-2"), /already merged into CON-1/)
    assert.throws(() => planMerge(p.root, "CON-1", "CASE-1"), { code: "two_kinds" })
    assert.throws(() => planMerge(p.root, "CON-1", "CON-1"), { code: "same_record" })
  })

  test("a plan that another writer made old is refused and nothing is written", (t) => {
    const p = people(t)
    const plan = planMerge(p.root, "CON-1", "CON-2")
    updateRecord(p.writer(), "contact", "CON-2", { fields: { email: "new@example.net" } })
    const before = readFileSync(recordPath(p.root, "contact", "CON-1"), "utf8")
    const done = applyMerge(p.root, "CON-1", "CON-2", NOW, plan.plan)
    assert.equal(done.ok ? "" : done.error, "plan_changed")
    assert.equal(readFileSync(recordPath(p.root, "contact", "CON-1"), "utf8"), before)
  })

  test("a merge stopped before the old record went is run again; a torn line is closed", (t) => {
    const p = people(t)
    const old = readFileSync(recordPath(p.root, "contact", "CON-2"), "utf8")
    const log = readFileSync(logPath(p.root, "contact", "CON-2"), "utf8")
    mergeRecords(p.writer(), "CON-1", "CON-2")
    // As a kill after the line and before the removal leaves it.
    writeFileSync(recordPath(p.root, "contact", "CON-2"), old)
    writeFileSync(logPath(p.root, "contact", "CON-2"), log)
    appendFileSync(mergedFile(p.root), '{"from":"CON-9"')
    assert.equal(p.get("CON-2")!.id, "CON-2")
    const entries = readLog(p.root, "contact", "CON-1").entries.length
    mergeRecords(p.writer(), "CON-1", "CON-2")
    assert.equal(p.get("CON-2")!.id, "CON-1")
    assert.equal(readLog(p.root, "contact", "CON-1").entries.length, entries)
    assert.equal(listRecords(p.root, "contact").records.length, 1)
  })

  test("a file of merged ids, or a record, that leads out of the project stops the merge before it writes", (t) => {
    const p = people(t)
    const outside = join(p.root, "..", `${basename(p.root)}-outside`)
    writeFileSync(outside, "")
    t.after(() => rmSync(outside, { force: true }))
    symlinkSync(outside, mergedFile(p.root))
    const before = readFileSync(recordPath(p.root, "contact", "CON-1"), "utf8")
    assert.throws(() => mergeRecords(p.writer(), "CON-1", "CON-2"), { code: "unsafe_path" })
    assert.equal(readFileSync(outside, "utf8"), "")
    rmSync(mergedFile(p.root))
    rmSync(recordPath(p.root, "contact", "CON-2"))
    symlinkSync(outside, recordPath(p.root, "contact", "CON-2"))
    assert.throws(() => mergeRecords(p.writer(), "CON-1", "CON-2"), { code: "invalid_record" })
    assert.equal(readFileSync(recordPath(p.root, "contact", "CON-1"), "utf8"), before)
  })

  test("forgetting the kept one searches for what the other held, its id included", (t) => {
    const p = people(t)
    p.write("notes/mail.txt", "Write to zd@example.net, please.")
    p.write("notes/ticket.txt", "See CON-2.")
    mergeRecords(p.writer(), "CON-1", "CON-2")
    const plan = planForget(p.root, "CON-1")
    assert.ok(plan.values.some((v) => v.text === "zd@example.net" && !v.weak), JSON.stringify(plan.values))
    assert.ok(plan.values.some((v) => v.text === "CON-2"))
    assert.ok(plan.kept.some((f) => f.path === "notes/mail.txt"))
    assert.throws(() => forget(p.root, "CON-2", NOW), /merged into CON-1/)
    forget(p.root, "CON-1", NOW)
    assert.equal(p.get("CON-2"), undefined)
    assert.equal(createRecord(p.writer(), "contact", { fields: { name: "Next" } }).id, "CON-3")
    assert.ok(!readFileSync(join(p.root, ".flows/records/merged.jsonl"), "utf8").includes("zd@"))
  })

  test("the command shows the plan, asks, and `record` answers for the old id", (t) => {
    const p = people(t)
    const shown = p.cli(["records", "merge", "con-1", "con-2"])
    assert.equal(shown.code, 1, shown.out)
    assert.match(shown.out, /phone: - \| \+33 6 12 34 56 78 -> \+33 6 12 34 56 78 {2}\(filled from CON-2\)/)
    assert.match(shown.out, /email: zoe@example.org \| zd@example.net -> zoe@example.org {2}\(the one of CON-2 is not kept\)/)
    assert.match(shown.err, /there is no terminal to ask on/)
    assert.equal(p.cli(["records", "duplicates"]).out.includes("CON-1"), true)
    const done = p.cli(["records", "merge", "CON-1", "CON-2", "--yes"])
    assert.equal(done.code, 0, done.err + done.out)
    assert.match(done.out, /merged CON-2 into CON-1: 2 link\(s\) turned/)
    assert.match(p.cli(["record", "con-2"]).out, /CON-2 was merged into CON-1:\nCON-1 {2}Zoé Durand/)
    assert.match(p.cli(["record", "log", "CON-2"]).out, /\(on CON-2\)/)
  })
})

describe("forget --linked", () => {
  const LEAD = `version: 1
prefix: LEAD
personal: [title]
statuses: [ new ]
fields:
  person: { type: link, kind: contact }
  phone: { type: string, personal: true }
`

  test("takes the records that are about the person alone, in one plan, and only unlinks the others", (t) => {
    const p = people(t)
    p.write(".flows/kinds/lead.yaml", LEAD)
    createRecord(p.writer(), "lead", { title: "Roof for Zoé", fields: { person: "CON-1", phone: "07 11 22 33 44" } })
    createRecord(p.writer(), "case", { title: "noise", fields: { others: ["CON-1"] } })
    updateRecord(p.writer(), "contact", "CON-2", { fields: { manager: "CON-1" } })
    p.write("notes/call.txt", "called 07 11 22 33 44")
    const without = planForget(p.root, "CON-1")
    assert.equal(without.also, undefined)
    assert.ok(without.links.some((l) => l.id === "LEAD-1"))
    const plan = planForget(p.root, "CON-1", true)
    // CASE-1 names others too, and CON-2 is of the same kind: they stay.
    assert.deepEqual(plan.also?.map((r) => r.id).sort(), ["CASE-2", "LEAD-1"])
    assert.deepEqual([...new Set(plan.links.map((l) => l.id))].sort(), ["CASE-1", "CON-2"])
    assert.ok(plan.kept.some((f) => f.path === "notes/call.txt"), "what only the lead held is searched for too")
    forget(p.root, "CON-1", NOW, "owner", { linked: true })
    assert.deepEqual(listRecords(p.root).records.map((r) => r.id).sort(), ["CASE-1", "CON-2"])
    assert.deepEqual([p.get("CASE-1")!.fields.others, p.get("CON-2")!.fields.manager], [["CON-2"], undefined])
    assert.equal(createRecord(p.writer(), "lead", { title: "next" }).id, "LEAD-2")
  })

  test("a record that was linked after the plan was shown refuses it; the command takes --linked", (t) => {
    const p = people(t)
    p.write(".flows/kinds/lead.yaml", LEAD)
    createRecord(p.writer(), "lead", { title: "one", fields: { person: "CON-1" } })
    const shown = p.cli(["records", "forget", "CON-1", "--linked"])
    assert.equal(shown.code, 1, shown.out)
    assert.match(shown.out, /removed: the record, 1 that links to it, and their history/)
    assert.match(p.cli(["records", "forget", "CON-1"]).out, /--linked forgets them too/)
    const done = p.cli(["records", "forget", "CON-1", "--linked", "--yes"])
    assert.equal(done.code, 0, done.err + done.out)
    assert.match(done.out, /forgot CON-1: the record and LEAD-1/)
  })
})

describe("merge in the page", () => {
  test("pairs and the plan are read by GET, and the gesture takes ids and a hash only", (t) => {
    const p = people(t)
    const read = (parts: string[], query = "") => handleMerge(p.root, parts, new URLSearchParams(query))
    assert.equal((read(["records", "duplicates"])!.body as { pairs: unknown[] }).pairs.length, 1)
    const plan = (read(["records", "CON-1", "merge"], "with=CON-2")!.body as { plan: string }).plan
    assert.throws(() => read(["records", "CON-1", "merge"], "with=../../x"), /No such record/)
    assert.equal(read(["records", "CON-1"]), undefined)
    assert.deepEqual(readGesture({ type: "merge", keep: "CON-1", gone: "CON-2", plan }), { type: "merge", keep: "CON-1", gone: "CON-2", plan })
    assert.throws(() => readGesture({ type: "merge", keep: "CON-1", gone: "../CON-2", plan }), /gone/)
    assert.throws(() => readGesture({ type: "merge", keep: "CON-1", gone: "CON-2" }), /plan/)
  })
})

test("title= fills the field that holds the title, and does not replace it", (t) => {
  const { writer } = people(t)
  assert.equal(createRecord(writer(), "contact", { title: "Ada Moss", fields: {} }).fields.name, "Ada Moss")
  assert.equal(createRecord(writer(), "contact", { title: "Doctor", fields: { name: "Ada Moss" } }).fields.name, "Ada Moss")
})
