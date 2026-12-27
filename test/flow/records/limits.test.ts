import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { checkInputs } from "../../../src/flow/def/output.ts"
import { inputSpecs } from "../../../src/flow/def/spec.ts"
import { Problems } from "../../../src/flow/def/check.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { getRecord, listRecords, pickKind } from "../../../src/flow/records/store.ts"
import { planImport } from "../../../src/flow/records/transfer/plan.ts"
import { addToRecord, createRecord, updateRecord, upsertRecord } from "../../../src/flow/records/write.ts"
import { checkFields } from "../../../src/flow/run/exec/human.ts"
import { finished, project, start } from "../run/helpers.ts"

const PART = `version: 1
prefix: PRT
statuses: [ok]
fields:
  stock: { type: number, min: 0 }
  share: { type: number, min: 0, max: 100 }
  note: { type: string }
`

function parts(kind = PART) {
  const p = project({})
  p.write(".flows/kinds/part.yaml", kind)
  const writer = () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date("2026-02-28T10:00:00.000Z") })
  const file = (id: string) => readFileSync(join(p.root, ".flows/records/part", `${id}.md`), "utf8")
  return { ...p, writer, file }
}

const source = { run: "r-1", node: "take", visit: 1 }
const once = () => ({ source, since: 1, note: () => assert.fail("nothing may be marked for a refused add") })

describe("min and max", () => {
  test("a kind with a limit that can not hold is refused with the reason", () => {
    for (const [field, said] of [
      ["{ type: string, min: 1 }", /only goes with `type: number`/],
      ["{ type: number, min: x }", /must be a number/],
      ["{ type: number, min: 2, max: 1 }", /no value would fit/],
      ["{ type: number, min: 1, default: 0 }", /must be at least 1, not 0/],
      ["{ type: number, max: 3, enum: [1, 4] }", /must be at most 3, not 4/],
    ] as const) {
      const p = parts(`version: 1\nprefix: PRT\nstatuses: [ok]\nfields:\n  n: ${field}\n`)
      const [kind] = loadKinds(p.root)
      assert.match(kind!.problems.map((x) => x.message).join(), said, field)
    }
  })

  test("create, update and upsert refuse a number outside and write nothing", () => {
    const p = parts()
    assert.throws(() => createRecord(p.writer(), "part", { title: "bolt", fields: { stock: -1 } }), { code: "out_of_range", message: /"stock" must be at least 0, not -1/ })
    assert.equal(listRecords(p.root, "part").records.length, 0)
    createRecord(p.writer(), "part", { title: "bolt", fields: { stock: 0, share: 100 } })
    const before = p.file("PRT-1")
    assert.throws(() => updateRecord(p.writer(), "part", "PRT-1", { fields: { share: 100.5 } }), { code: "out_of_range" })
    assert.throws(() => upsertRecord(p.writer(), "part", "title", { fields: { title: "bolt", stock: -2 } }, source), { code: "out_of_range" })
    assert.equal(p.file("PRT-1"), before)
  })

  test("add names the record, the field, what it holds and what was asked, and changes nothing", () => {
    const p = parts()
    createRecord(p.writer(), "part", { title: "bolt", fields: { stock: 3 } })
    const before = p.file("PRT-1")
    assert.throws(() => addToRecord(p.writer(), "part", "PRT-1", { stock: -5 }, { fields: { note: "taken" } }, once()),
      { code: "out_of_range", message: 'PRT-1: "stock" holds 3, and adding -5 would give -2, which is below the minimum 0. Nothing was changed.' })
    assert.equal(p.file("PRT-1"), before)
    // Two takers of the last three: the second is refused on what the first left.
    const taken = addToRecord(p.writer(), "part", "PRT-1", { stock: -3 }, {}, { ...once(), note: () => {} })
    assert.equal(taken.fields.stock, 0)
    assert.throws(() => addToRecord(p.writer(), "part", "PRT-1", { stock: -3 }, {}, { ...once(), source: { ...source, run: "r-2" } }), { code: "out_of_range" })
  })

  test("a record that was already outside stays readable, is named, and its other fields can change", () => {
    const p = parts(PART.replace(", min: 0 }", " }"))
    createRecord(p.writer(), "part", { title: "bolt", fields: { stock: -4 } })
    p.write(".flows/kinds/part.yaml", PART)
    const def = pickKind(loadKinds(p.root), "part")
    const found = getRecord(p.root, def, "PRT-1")!
    assert.ok(!found.record.broken)
    assert.deepEqual(found.problems.map((x) => [x.severity, x.path, x.message]), [["warning", "fields.stock", "must be at least 0, not -4"]])
    assert.equal(updateRecord(p.writer(), "part", "PRT-1", { fields: { note: "count it" } }).fields.note, "count it")
    // Writing the value it holds is no change, and adding nothing is none either.
    updateRecord(p.writer(), "part", "PRT-1", { fields: { stock: -4 } })
    addToRecord(p.writer(), "part", "PRT-1", { stock: 0 }, {}, { ...once(), note: () => {} })
    assert.throws(() => updateRecord(p.writer(), "part", "PRT-1", { fields: { stock: -3 } }), { code: "out_of_range" })
    const rows = [{ row: 2, values: { title: "bolt", stock: -4, note: "from a file" } }, { row: 3, values: { title: "nut", stock: -1 } }]
    const plan = planImport({ root: p.root, kinds: loadKinds(p.root), kind: "part", key: "title", rows })
    assert.deepEqual(plan.map((row) => row.action), ["update", "refused"])
    assert.match(plan[1]!.message!, /stock must be at least 0, not -1/)
  })

  test("an answer and a run input stay within them", () => {
    const problems = new Problems()
    const specs = inputSpecs(problems, "fields", { qty: { type: "number", min: 1, max: 10 } }, () => {})
    assert.deepEqual(problems.list, [])
    assert.deepEqual(checkFields(specs, { qty: 11 }), { problem: 'field "qty" must be at most 10, not 11' })
    assert.deepEqual(checkFields(specs, { qty: 1 }), { fields: { qty: 1 } })
    assert.equal(checkInputs({ inputs: specs }, { qty: "0" }).problems[0]?.message, "must be at least 1, not 0")
  })

  test("a refused add goes to on: failure; a taken one gives the new value in the output", async () => {
    const p = parts()
    createRecord(p.writer(), "part", { title: "bolt", fields: { stock: 3 } })
    p.write(".flows/flows/take.yaml", `version: 1
inputs: { n: { type: number, required: true, min: 1 } }
nodes:
  take: { type: record, action: update, kind: part, record: PRT-1, add: { stock: "{{ 0 - inputs.n }}" } }
  left: { type: set, values: { stock: "{{ nodes.take.output.fields.stock }}" } }
  short: { type: set, values: { why: "{{ nodes.take.error.code }}" } }
edges:
  - take -> left
  - { from: take, to: short, on: failure }
outputs: { stock: nodes.left.output.stock, why: nodes.short.output.why }
`)
    const engine = await p.engine()
    const took = await finished(engine, await start(engine, "take", { n: 2 }))
    assert.deepEqual([took.outputs?.stock, took.outputs?.why ?? null], [1, null], JSON.stringify(took.error))
    const refused = await finished(engine, await start(engine, "take", { n: 2 }))
    assert.equal(refused.outputs?.why, "out_of_range", JSON.stringify(refused.error))
    assert.equal(getRecord(p.root, pickKind(loadKinds(p.root), "part"), "PRT-1")!.record.fields.stock, 1)
  })
})
