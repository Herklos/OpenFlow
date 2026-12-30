import assert from "node:assert/strict"
import { test } from "node:test"
import { read } from "../../../apps/openflow/src/edit/model/doc.ts"
import { addField, fieldNameProblem, fieldsOf, freePrefix, kindNameOf, moveField, nameOf, newKind, newStatus, removeField, renameField, setShape, setStatus, shapeOf, statusesOf } from "../../../apps/openflow/src/kind-edit/model.ts"
import { movesOf, noRenames, planOf, quiet, rename } from "../../../apps/openflow/src/kind-edit/moves.ts"

const SOURCE = `version: 1
title: Invoices
prefix: INV
title_field: supplier
# The order matters
statuses:
  - open
  - { id: paid, title: Paid, done: true }
fields:
  supplier: string
  amount: { type: number, format: money, unit: EUR, default: 5 } # before tax
  due: { type: string, format: date, deadline: true, personal: true }
`
const data = (source: string) => read(source)!
const keys = (source: string) => fieldsOf(data(source)).map((f) => f.name)

test("short forms are read, and made whole only when changed", () => {
  assert.deepEqual(statusesOf(data(SOURCE)), [{ id: "open", done: false }, { id: "paid", title: "Paid", done: true }])
  const out = setStatus(SOURCE, 0, "title", "To pay")
  assert.deepEqual(statusesOf(data(out))[0], { id: "open", title: "To pay", done: false })
  assert.match(out, /# The order matters/)
  assert.equal(shapeOf(fieldsOf(data(SOURCE))[0]!.spec), "text")
})

test("a field moves, is renamed with the title it gives, and is removed", () => {
  assert.deepEqual(keys(moveField(SOURCE, 2, 0)), ["due", "supplier", "amount"])
  const renamed = renameField(SOURCE, "supplier", "vendor")
  assert.deepEqual(keys(renamed), ["vendor", "amount", "due"])
  assert.equal(data(renamed).title_field, "vendor")
  assert.match(renamed, /# before tax/)
  assert.equal(renameField(SOURCE, "supplier", "due"), SOURCE)
  const removed = removeField(SOURCE, "supplier")
  assert.deepEqual(keys(removed), ["amount", "due"])
  assert.equal(data(removed).title_field, undefined)
})

test("a field holds something else: what no longer fits goes, the rest stays", () => {
  const spec = (source: string, name: string) => fieldsOf(data(source)).find((f) => f.name === name)!.spec
  assert.deepEqual(spec(setShape(SOURCE, "amount", spec(SOURCE, "amount"), "percent"), "amount"), { type: "number", format: "percent" })
  assert.deepEqual(spec(setShape(SOURCE, "due", spec(SOURCE, "due"), "datetime"), "due"), { type: "string", format: "datetime", deadline: true, personal: true })
  assert.deepEqual(spec(setShape(SOURCE, "due", spec(SOURCE, "due"), "link"), "due"), { type: "link", personal: true })
  assert.equal(spec(setShape(SOURCE, "supplier", spec(SOURCE, "supplier"), "long"), "supplier").format, "multiline")
})

test("names come from titles and are free", () => {
  assert.equal(nameOf("Due on", []), "due_on")
  assert.equal(nameOf("Status", []), "status_2")
  assert.equal(nameOf("Été 2026", ["ete_2026"]), "ete_2026_2")
  assert.deepEqual(newStatus("In review", []), { id: "in-review" })
  assert.deepEqual(newStatus("Paid (late)", []), { id: "paid-late", title: "Paid (late)" })
  const added = addField(SOURCE, "Paid by", "choice")
  assert.equal(added.name, "paid_by")
  assert.deepEqual(keys(added.source), ["supplier", "amount", "due", "paid_by"])
  assert.deepEqual(keys(addField("version: 1\ntitle: X\n", "Size", "number").source), ["size"])
  assert.ok(fieldNameProblem("title", []) && fieldNameProblem("2x", []) && fieldNameProblem("a", ["a"]))
  assert.equal(fieldNameProblem("a", ["b"]), "")
})

test("the name of one record", () => {
  assert.deepEqual(["Field trips", "Deliveries", "Glasses", "Boxes", "Status", "Analysis", "Staff", "Expenses"].map(kindNameOf), ["field-trip", "delivery", "glass", "box", "status", "analysis", "staff", "expense"])
})

test("a prefix nobody has", () => {
  assert.equal(freePrefix("Field trips", []), "FIE")
  assert.equal(freePrefix("Field trips", ["FIE"]), "FIEL")
  assert.match(freePrefix("Ox", ["OX"]), /^OX\d$/)
  assert.match(freePrefix("旅行", []), /^REC\d?$/)
  assert.equal(statusesOf(data(newKind("Field trips", "FIE"))).length, 2)
})

test("what saving does to the records", () => {
  const used = { total: 5, statuses: { open: 3, paid: 2 }, fields: { supplier: 5, amount: 4 } }
  let renames = rename(noRenames, "statuses", "open", "todo")
  renames = rename(renames, "statuses", "todo", "to-pay")
  let text = setStatus(SOURCE, 0, "id", "to-pay")
  text = removeField(text, "amount")
  const plan = planOf(SOURCE, text, renames, used)
  assert.deepEqual(plan, { follow: [{ part: "statuses", name: "open", to: "to-pay", count: 3 }], strays: [], dropped: [{ name: "amount", count: 4 }] })
  assert.deepEqual(movesOf(plan, {}), { statuses: { open: "to-pay" } })
  assert.ok(!quiet(plan, {}))
  // Without the rename, a status that is gone needs an answer.
  const stray = planOf(SOURCE, text, noRenames, used)
  assert.deepEqual(stray.strays, [{ name: "open", count: 3 }])
  assert.deepEqual(movesOf(stray, { open: "paid" }), { statuses: { open: "paid" } })
  // Renamed back: nothing happens.
  const back = planOf(SOURCE, SOURCE, rename(renames, "statuses", "to-pay", "open"), used)
  assert.ok(quiet(back, {}))
  assert.equal(movesOf(back, {}), undefined)
})

test("the field that says a currency is followed when it is renamed, and let go when it is removed", () => {
  const source = "fields:\n  amount: { type: number, format: money, unit: EUR, unit_from: currency }\n  currency: { type: string }\n"
  assert.match(renameField(source, "currency", "coin"), /unit_from: coin/)
  assert.doesNotMatch(removeField(source, "currency"), /unit_from/)
})
