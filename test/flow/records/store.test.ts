import assert from "node:assert/strict"
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { backlinks, brokenLinks } from "../../../src/flow/records/links.ts"
import { queryRecords } from "../../../src/flow/records/list.ts"
import { getRecord, listRecords, pickKind, RecordError } from "../../../src/flow/records/store.ts"
import { createRecord, deleteRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { records } from "./fixture.ts"

const code = (expected: string, part?: RegExp) => (error: unknown) =>
  error instanceof RecordError && error.code === expected && (!part || part.test(error.message))

const file = (root: string, path: string) => readFileSync(join(root, ".flows", "records", path), "utf8")

describe("kinds", () => {
  test("deadline goes with a date", () => {
    const p = records()
    p.write(".flows/kinds/invoice.yaml", "version: 1\nprefix: INV\nstatuses: [a]\nfields:\n  due: { type: string, format: date, deadline: true }\n  other: { type: string, deadline: true }\n  no: { type: string, format: date, deadline: false }\n")
    const kind = loadKinds(p.root).find((k) => k.name === "invoice")!
    assert.deepEqual(kind.problems.map((x) => x.path), ["fields.other.deadline"])
    p.write(".flows/kinds/invoice.yaml", "version: 1\nprefix: INV\nstatuses: [a]\nfields:\n  due: { type: string, format: date, deadline: true }\n  no: { type: string, format: date, deadline: false }\n")
    assert.deepEqual(loadKinds(p.root).find((k) => k.name === "invoice")!.def!.fields, { due: { type: "string", format: "date", deadline: true }, no: { type: "string", format: "date" } })
  })

  test("problems name their line, and a broken kind hides no other", () => {
    const p = records()
    p.write(".flows/kinds/bad.yaml", "version: 1\nprefix: inv\nstatuses: []\nfields:\n  title: { type: string }\n  other: { type: link, kind: nothing }\n")
    p.write(".flows/kinds/twin.yaml", "version: 1\nprefix: INV\nstatuses: [open]\n")
    const kinds = loadKinds(p.root)
    assert.deepEqual(kinds.map((k) => [k.name, !!k.def]), [["bad", false], ["invoice", true], ["order", true], ["twin", false]])
    const problems = kinds[0]!.problems
    const lineOf = (path: string) => problems.find((x) => x.path === path)?.line
    assert.equal(lineOf("prefix"), 2)
    assert.equal(lineOf("statuses"), 3)
    assert.equal(lineOf("fields.title"), 5)
    assert.match(problems.find((x) => x.path === "fields.other.kind")!.message, /unknown kind "nothing"/)
    assert.match(kinds[3]!.problems[0]!.message, /already the prefix of kind "invoice"/)
  })
})

describe("record files", () => {
  test("are written in one order, and a change touches only what changed", () => {
    const p = records()
    const made = createRecord(p.writer(), "invoice", { fields: { title: "Acme", amount: 12, supplier: "Acme" }, body: "Line one\n\n  kept   as is" })
    assert.equal(made.id, "INV-1")
    assert.equal(file(p.root, "invoice/INV-1.md"), [
      "---", "title: Acme", "status: received", "created_at: 2026-03-01T10:00:00.000Z", "updated_at: 2026-03-01T10:00:00.000Z", "updated_by: owner",
      "fields:", "  supplier: Acme", "  amount: 12", "---", "Line one", "", "  kept   as is", "",
    ].join("\n"))

    // A comment, a quoted value and the body a person wrote stay.
    const path = join(p.root, ".flows", "records", "invoice", "INV-1.md")
    writeFileSync(path, file(p.root, "invoice/INV-1.md").replace("supplier: Acme", "supplier: 'Acme' # checked"))
    updateRecord(p.writer("2026-03-02T00:00:00.000Z", "r-1"), "invoice", "INV-1", { status: "approved", fields: { due: "2026-04-01" } })
    const after = file(p.root, "invoice/INV-1.md")
    assert.match(after, /supplier: 'Acme' # checked\n  amount: 12\n  due: 2026-04-01\n---\nLine one\n\n  kept   as is\n$/)
    assert.match(after, /status: approved\ncreated_at: 2026-03-01T10:00:00.000Z\nupdated_at: 2026-03-02T00:00:00.000Z\nupdated_by: r-1\n/)

    // The same values again write nothing.
    updateRecord(p.writer("2026-03-03T00:00:00.000Z"), "invoice", "INV-1", { status: "approved", fields: { amount: 12 } })
    assert.equal(file(p.root, "invoice/INV-1.md"), after)
    updateRecord(p.writer("2026-03-03T00:00:00.000Z"), "invoice", "INV-1", { fields: { due: null } })
    assert.doesNotMatch(file(p.root, "invoice/INV-1.md"), /due:/)
  })

  test("values are checked against the kind, and links against their target", () => {
    const p = records()
    const make = (fields: Record<string, unknown>) => () => createRecord(p.writer(), "invoice", { fields: fields as never })
    assert.throws(make({ title: "x" }), code("invalid_fields", /"supplier" is required/))
    assert.throws(make({ supplier: "s" }), code("invalid_fields", /needs a title/))
    assert.throws(make({ title: "x", supplier: "s", amount: "12" }), code("invalid_fields", /must be a number/))
    assert.throws(make({ title: "x", supplier: "s", amont: 1 }), code("invalid_fields", /did you mean "amount"|amount/))
    assert.throws(make({ title: "x", supplier: "s", status: "lost" }), code("invalid_fields", /received, approved, paid/))
    assert.throws(make({ title: "x", supplier: "s", order: "ORD-9" }), code("missing_link", /no record ORD-9/))
    assert.deepEqual(readdirSync(join(p.root, ".flows")).includes("records"), false)

    createRecord(p.writer(), "order", { title: "Desk" })
    createRecord(p.writer(), "invoice", { fields: { title: "x", supplier: "s", order: "ORD-1" } })
    assert.deepEqual(backlinks(p.root, loadKinds(p.root), "order", "ORD-1").map((l) => [l.id, l.field]), [["INV-1", "order"]])
    assert.throws(() => deleteRecord(p.writer(), "order", "ORD-1"), code("linked", /INV-1 \(order\)/))
    rmSync(join(p.root, ".flows", "records", "order", "ORD-1.md"))
    assert.match(brokenLinks(p.root, loadKinds(p.root))[0]!.message, /broken link: there is no record ORD-1/)
  })

  test("a base that no longer matches is refused and shows what is there", () => {
    const p = records()
    const made = createRecord(p.writer(), "invoice", { fields: { title: "Acme", supplier: "Acme", amount: 1 } })
    updateRecord(p.writer("2026-03-02T00:00:00.000Z", "r-9"), "invoice", "INV-1", { fields: { amount: 2 } }, made.hash)
    const before = file(p.root, "invoice/INV-1.md")
    assert.throws(() => updateRecord(p.writer(), "invoice", "INV-1", { status: "paid", fields: { amount: 3 } }, made.hash), code("conflict", /by r-9.*status "received", amount 2/))
    assert.throws(() => deleteRecord(p.writer(), "invoice", "INV-1", made.hash), code("conflict"))
    assert.equal(file(p.root, "invoice/INV-1.md"), before)
  })

  test("a broken file is named with its line and hides no other", () => {
    const p = records()
    createRecord(p.writer(), "invoice", { fields: { title: "Good", supplier: "s" } })
    p.write(".flows/records/invoice/INV-2.md", "---\ntitle: [unclosed\n---\n")
    p.write(".flows/records/invoice/INV-3.md", "---\ntitle: By hand\nstatus: received\nfields:\n  supplier: s\n  amount: lots\n---\n")
    p.write(".flows/records/invoice/notes.txt", "x")
    const { records: found, problems } = listRecords(p.root, "invoice")
    assert.deepEqual(found.map((r) => [r.id, !!r.broken]), [["INV-1", false], ["INV-3", true]])
    const at = (name: string) => problems.find((x) => x.file.endsWith(name) && x.severity === "error")
    assert.ok(at("INV-2.md")!.line! >= 2)
    assert.equal(at("INV-3.md")!.line, 6)
    assert.ok(at("notes.txt"))
    // A new record does not reuse the number of a broken one.
    assert.equal(createRecord(p.writer(), "invoice", { fields: { title: "n", supplier: "s" } }).id, "INV-4")
  })

  test("ids and kinds never leave the folder, and links are not followed", () => {
    const p = records()
    const def = pickKind(loadKinds(p.root), "invoice")
    for (const id of ["../x", "INV-../../x", "INV-0", "ORD-1"]) assert.throws(() => getRecord(p.root, def, id), code("unknown_record"), id)
    assert.throws(() => createRecord(p.writer(), "../kinds", {}), code("unknown_kind"))

    const outside = join(p.base, "outside")
    mkdirSync(outside)
    writeFileSync(join(outside, "secret.md"), "---\ntitle: secret\nstatus: received\nfields: { supplier: s }\n---\n")
    mkdirSync(join(p.root, ".flows", "records", "invoice"), { recursive: true })
    symlinkSync(join(outside, "secret.md"), join(p.root, ".flows", "records", "invoice", "INV-1.md"))
    assert.deepEqual(listRecords(p.root, "invoice").records, [])
    assert.match(listRecords(p.root, "invoice").problems[0]!.message, /link/)

    rmSync(join(p.root, ".flows", "records", "invoice"), { recursive: true })
    symlinkSync(outside, join(p.root, ".flows", "records", "invoice"))
    assert.throws(() => createRecord(p.writer(), "invoice", { fields: { title: "x", supplier: "s" } }), code("unsafe_path"))
    assert.deepEqual(readdirSync(outside), ["secret.md"])
  })

  test("5,000 records list in about a second", () => {
    const p = records()
    mkdirSync(join(p.root, ".flows", "records", "invoice"), { recursive: true })
    for (let i = 1; i <= 5000; i++) {
      writeFileSync(join(p.root, ".flows", "records", "invoice", `INV-${i}.md`), `---\ntitle: Invoice ${i}\nstatus: received\ncreated_at: 2026-01-01T00:00:00.000Z\nupdated_at: 2026-01-01T00:00:00.000Z\nupdated_by: owner\nfields:\n  supplier: Acme\n  amount: ${i}\n---\nbody\n`)
    }
    const started = performance.now()
    const found = queryRecords(p.root, loadKinds(p.root), { kind: "invoice", where: "record.amount > 10", sort: "-amount", limit: 3 })
    const took = performance.now() - started
    assert.equal(found.total, 4990)
    assert.deepEqual(found.records.map((r) => r.id), ["INV-5000", "INV-4999", "INV-4998"])
    // Room for a loaded machine; alone it takes about one second.
    assert.ok(took < 6000, `${Math.round(took)}ms`)
    console.log(`5,000 records: ${Math.round(took)}ms`)
  })
})
