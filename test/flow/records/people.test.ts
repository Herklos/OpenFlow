import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { describe, test } from "node:test"
import { evaluate } from "../../../src/flow/def/expr-eval.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { duplicates, ignoredPairs } from "../../../src/flow/records/merge/duplicates.ts"
import { mergeRecords } from "../../../src/flow/records/merge/apply.ts"
import { matchRecords, offers } from "../../../src/flow/records/merge/match.ts"
import { applyDistinct, joinPair, keepApart } from "../../../src/flow/records/merge/people.ts"
import { handleMerge } from "../../../src/flow/records/merge/web.ts"
import { getRecord, listRecords, pickKind } from "../../../src/flow/records/store.ts"
import { createRecord, updateRecord, upsertRecord } from "../../../src/flow/records/write.ts"
import { project } from "../cli/helpers.ts"

const PERSON = `version: 1
prefix: CON
title_field: name
statuses: [ active, { id: inactive, done: true } ]
fields:
  name: { type: string, personal: true }
  email: { type: string, format: email, personal: true }
  phone: { type: string, personal: true }
`

const CASE = `version: 1
prefix: CASE
statuses: [ open ]
fields:
  customer: { type: string }
  email: { type: string }
  person: { type: link, kind: contact, like: true }
`

const NOW = new Date("2026-02-28T10:00:00.000Z")

function setup(t: Parameters<typeof project>[0]) {
  const p = project(t, {}, [])
  p.write(".flows/kinds/contact.yaml", PERSON)
  p.write(".flows/kinds/case.yaml", CASE)
  const writer = () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: NOW })
  const add = (fields: Record<string, string>) => createRecord(writer(), "contact", { fields })
  add({ name: "Ana Silva", email: "info@acme.example" })
  add({ name: "Ana Silva", phone: "+351 21 000 0000" })
  add({ name: "Rui Silva", phone: "+351 21 000 0000", email: "INFO@acme.example" })
  const open = () => duplicates(p.root, loadKinds(p.root)).map((d) => `${d.keep.id} ${d.gone.id}`)
  return { ...p, writer, add, open }
}

describe("who a record is about", () => {
  test("an email counts more than a phone, a phone more than a name, and all are offers", (t) => {
    const p = setup(t)
    const ids = (given: object) => matchRecords(p.root, loadKinds(p.root), "contact", given).map((m) => `${m.id} ${m.same.join()}`)
    assert.deepEqual(ids({ email: "Info@ACME.example" }), ["CON-1 email", "CON-3 email"])
    assert.deepEqual(ids({ email: "info@acme.example", phone: "00351210000000", name: "silva ana" }), ["CON-3 email,phone", "CON-1 email,name", "CON-2 phone,name"])
    assert.deepEqual(ids({ name: "", phone: "12" }), [])
  })

  test("matches() takes the three values or a map, and its errors hold no value", (t) => {
    const p = setup(t)
    loadKinds(p.root)
    const run = (expression: string, inputs: object) => evaluate(expression, { inputs } as never)
    assert.deepEqual(run("pluck(matches('contact', inputs.email, '', inputs.name), 'id')", { email: "info@acme.example", name: "Rui Silva" }), ["CON-3", "CON-1"])
    assert.deepEqual(run("pluck(matches('contact', inputs), 'id')", { phone: "+351 21 000 0000" }), ["CON-2", "CON-3"])
    assert.throws(() => run("matches('contact', inputs.email)", { email: ["secret@x.example"] }), (error: Error) => /needs text for the email, got a list/.test(error.message) && !error.message.includes("secret"))
    assert.throws(() => run("matches('nobody', 'a@b.example')", {}), /matches\(\): no kind "nobody"/)
  })

  test("a like link that is empty is offered, one that is set is left", (t) => {
    const p = setup(t)
    const def = pickKind(loadKinds(p.root), "case")
    const found = offers(p.root, loadKinds(p.root), def, { customer: "Rui Silva" })
    assert.deepEqual(found.map((o) => [o.field, o.matches.map((m) => m.id)]), [["person", ["CON-3"]]])
    assert.deepEqual(offers(p.root, loadKinds(p.root), def, { customer: "Rui Silva", person: "CON-1" }), [])
    const reply = handleMerge(p.root, ["records", "like"], new URLSearchParams({ kind: "contact", name: "rui silva" }))!
    assert.match(JSON.stringify(reply), /CON-3/)
  })
})

describe("two that are not the same", () => {
  test("are not asked again until one of them changes", (t) => {
    const p = setup(t)
    assert.deepEqual(p.open(), ["CON-1 CON-2", "CON-1 CON-3", "CON-2 CON-3"])
    assert.equal(keepApart(p.root, "CON-2", "CON-1", NOW, "owner").ignored, true)
    assert.deepEqual(applyDistinct(p.root, "CON-1", "CON-2", NOW), { ok: true, data: { keep: "CON-1", gone: "CON-2", ignored: true } })
    assert.deepEqual(p.open(), ["CON-1 CON-3", "CON-2 CON-3"])
    assert.deepEqual(ignoredPairs(p.root, loadKinds(p.root)).map((d) => [d.keep.id, d.gone.id, d.same.join()]), [["CON-1", "CON-2", "name"]])
    updateRecord(p.writer(), "contact", "CON-2", { fields: { email: "ana@example.org" } })
    assert.ok(p.open().includes("CON-1 CON-2"))
    assert.deepEqual(ignoredPairs(p.root, loadKinds(p.root)), [])
  })

  test("a pair joined meanwhile is not joined twice", (t) => {
    const p = setup(t)
    assert.equal(joinPair(p.writer(), "CON-1", "CON-2").merged, true)
    assert.deepEqual(joinPair(p.writer(), "CON-1", "CON-2"), { keep: "CON-1", gone: "CON-2", merged: false })
    assert.equal(keepApart(p.root, "CON-1", "CON-2", NOW, "owner").ignored, false)
    // Nobody was asked about CON-1 and CON-3.
    assert.deepEqual(joinPair(p.writer(), "CON-2", "CON-3"), { keep: "CON-1", gone: "CON-3", merged: false, changed: true })
    assert.ok(getRecord(p.root, pickKind(loadKinds(p.root), "contact"), "CON-3"))
    assert.throws(() => keepApart(p.root, "CON-1", "CON-1", NOW, "owner"), /one record/)
    assert.equal((applyDistinct(p.root, "CON-1", "CON-99", NOW) as { error: string }).error, "unknown_record")
  })
})

describe("a run made again after a merge", () => {
  test("writes to the record it went into, not to a new one", (t) => {
    const p = setup(t)
    const source = { run: "run-1", node: "save", visit: 1 }
    const made = createRecord(p.writer(), "contact", { fields: { name: "Lee Wu" } }, source)
    const keyed = { run: "run-2", node: "save", visit: 1 }
    const other = upsertRecord(p.writer(), "contact", "email", { fields: { name: "Kim", email: "kim@example.org" } }, keyed).record
    mergeRecords(p.writer(), "CON-1", made.id)
    mergeRecords(p.writer(), "CON-2", other.id)
    mergeRecords(p.writer(), "CON-1", "CON-2")
    const count = listRecords(p.root, "contact").records.length
    assert.equal(createRecord(p.writer(), "contact", { fields: { name: "Lee Wu" } }, source).id, "CON-1")
    assert.equal(createRecord(p.writer(), "contact", { fields: { phone: "+351 21 999 9999" } }, { ...source, visit: 2 }, 1).id, "CON-1")
    assert.equal(upsertRecord(p.writer(), "contact", "email", { fields: { name: "Kim", email: "kim@example.org" } }, { ...keyed, visit: 2 }, 1).record.id, "CON-1")
    assert.equal(listRecords(p.root, "contact").records.length, count)
    assert.equal(getRecord(p.root, pickKind(loadKinds(p.root), "contact"), made.id)!.record.fields.phone, "+351 21 999 9999")
    rmSync(`${p.root}/.flows/records/merged.jsonl`)
  })
})
