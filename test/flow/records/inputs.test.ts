import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { prepareFlow } from "../../../src/flow/run/exec/flow.ts"
import { records } from "./fixture.ts"

const flow = (input: string) => `version: 1\ninputs:\n  invoice: { ${input} }\nnodes:\n  a: { type: set, values: { x: 1 } }\n`

test("an input of a kind takes the id of a record that exists", () => {
  const p = records({ pay: flow("type: string, kind: invoice, when: \"record.status == 'approved'\", required: true") })
  const { config } = loadConfig(p.root)
  createRecord(p.writer(), "invoice", { title: "Paper", fields: { supplier: "Acme" } })
  const start = (invoice: string) => prepareFlow(p.root, config, "pay", { invoice })
  // `when` limits what is offered; the flow itself decides what to do with another status.
  assert.equal(start("INV-1").ok, true)
  const missing = start("INV-9")
  assert.deepEqual(missing.ok ? "" : [missing.error, missing.message], ["unknown_record", "inputs.invoice: there is no record INV-9"])
  const other = start("ORD-1")
  assert.match(other.ok ? "" : other.message, /not a record of kind "invoice"/)
  assert.equal(prepareFlow(p.root, config, "pay", { invoice: "INV-9" }, true).ok, true)
})

test("a wrong kind, field or type is named when the flow is checked", () => {
  const problems = (input: string) => {
    const p = records({ pay: flow(input) })
    return loadFlow(p.root, loadConfig(p.root).config, "pay")!.problems.map((one) => `${one.path}: ${one.message}`).join("\n")
  }
  assert.match(problems("type: string, kind: invoise"), /inputs\.invoice\.kind: unknown kind "invoise".*invoice/)
  assert.match(problems("type: string, kind: invoice, when: \"record.sttus == 'x'\""), /inputs\.invoice\.when: no field "sttus"/)
  assert.match(problems("type: number, kind: invoice"), /goes with `type: string`/)
  assert.match(problems("type: string, when: \"record.status\""), /only goes with `kind`/)
})

test("`when` of a record input may read the other inputs", async () => {
  const when = `supplier: { type: string }\n  invoice: { type: string, kind: invoice, when: "record.supplier == inputs.supplier" }`
  const p = records({ pay: `version: 1\ninputs:\n  ${when}\nnodes:\n  a: { type: set, values: { x: 1 } }\n`, bad: flow(`type: string, kind: invoice, when: "record.supplier == inputs.nobody"`) })
  const { config } = loadConfig(p.root)
  assert.deepEqual(loadFlow(p.root, config, "pay")!.problems, [])
  assert.match(loadFlow(p.root, config, "bad")!.problems[0]!.message, /unknown input "nobody"/)
  createRecord(p.writer(), "invoice", { title: "Paper", fields: { supplier: "Acme" } })
  createRecord(p.writer(), "invoice", { title: "Ink", fields: { supplier: "Other" } })
  const { queryRecords } = await import("../../../src/flow/records/list.ts")
  const offered = (inputs?: Record<string, string>) => queryRecords(p.root, loadKinds(p.root), { kind: "invoice", where: "record.supplier == inputs.supplier", inputs }).records.map((r) => r.title)
  assert.deepEqual(offered({ supplier: "Acme" }), ["Paper"])
  assert.deepEqual(offered({}), ["Paper", "Ink"])
  assert.throws(() => offered(), /unknown name "inputs"/)
})
