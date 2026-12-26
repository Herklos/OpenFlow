import assert from "node:assert/strict"
import { test } from "node:test"
import type { FlowDef } from "../../../../src/flow/types.ts"
import { evaluate } from "../../../../src/flow/def/expr-eval.ts"
import { readConditions, sayConditions, valuesAt, writeConditions, type Condition } from "../../../../apps/openflow/src/forms/conditions.ts"
import { alikeNeeds } from "../../../../apps/openflow/src/model/node-text.ts"
import { draftOf, moved, ruleOf } from "../../../../apps/openflow/src/settings/project/rules.ts"

const def = {
  name: "intake", inputs: { known: { type: "boolean" }, who: { type: "string", title: "Supplier" }, files: { type: "json" } },
  nodes: [
    { id: "read", type: "agent", title: "Read it", output: { type: "object", properties: { amount: { type: "number", unit: "EUR" }, sort: { type: "string", enum: ["goods", "travel"] }, day: { type: "string", format: "date" }, bank: { type: "object", properties: { iban: { type: "string" } } } } } },
    { id: "ask", type: "human", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], fields: {} },
    { id: "after", type: "agent", output: { type: "object", properties: { late: { type: "boolean" } } } },
  ],
  edges: [{ id: "a", from: "read", to: "ask" }, { id: "b", from: "ask", to: "after" }],
} as unknown as FlowDef
const values = valuesAt(def, "ask")

test("a question can be decided on what is known when it is asked", () => {
  assert.deepEqual(values.map((v) => v.path), ["inputs.known", "inputs.who", "nodes.read.output.amount", "nodes.read.output.sort", "nodes.read.output.day", "nodes.read.output.bank.iban"])
  assert.equal(values.at(-1)!.label, "Bank: Iban")
})

test("conditions are written, read back and mean what they say", () => {
  const list: Condition[] = [
    { path: "inputs.known", sign: "==", value: "true" }, { path: "nodes.read.output.amount", sign: "<", value: "49,5" },
    { path: "nodes.read.output.sort", sign: "!=", value: "travel" }, { path: "inputs.who", sign: "contains", value: "O'Neil && Co" },
  ]
  const written = writeConditions(list, values)
  assert.ok("when" in written)
  const env = (amount: unknown, sort: unknown) => ({ inputs: { known: true, who: "The O'NEIL && CO shop" }, nodes: { read: { output: { amount, sort } } } }) as never
  assert.equal(evaluate(written.when, env(40, "goods")), true)
  assert.equal(evaluate(written.when, env(60, "goods")), false)
  assert.equal(evaluate(written.when, env(undefined, "goods")), false)
  assert.equal(evaluate(written.when, env(40, undefined)), false)
  assert.deepEqual(readConditions(written.when, values), [list[0], { ...list[1]!, value: "49.5" }, list[2], { ...list[3]!, value: "o'neil && co" }])
  assert.equal(sayConditions(written.when, values), "Known is yes and Amount is less than 49.5 EUR and Sort is not Travel and Supplier has the words “o'neil && co”")
  assert.deepEqual(readConditions("", values), [])
  for (const own of ["inputs.known || inputs.who == 'a'", "inputs.known", "nodes.gone.output.x < 3", "nodes.read.output.amount < 50 && !inputs.known", "inputs.who < 'b'"]) assert.equal(readConditions(own, values), undefined, own)
  assert.deepEqual(writeConditions([{ path: "nodes.read.output.amount", sign: "<", value: "few" }], values), { problem: "Enter a number such as 1250 or 12.5", at: 0 })
})

test("a rule is changed in its place, and one the choices can not say stays an expression", () => {
  const rule = { name: "small", at: 2, flow: "intake", node: "ask", when: "inputs.known || true", choose: "yes", allow_writes: false, today: 3 }
  const draft = draftOf(rule, values)
  assert.deepEqual(draft.when, { expression: "inputs.known || true" })
  assert.deepEqual(ruleOf({ ...draft, max: "5" }, values, rule).rule, { at: 2, name: "small", flow: "intake", node: "ask", when: "inputs.known || true", choose: "yes", max_per_day: 5 })
  assert.deepEqual(Object.keys(ruleOf({ ...draftOf(undefined, []), max: "1.5" }, []).errors), ["flow", "node", "choose", "max"])
  assert.deepEqual(moved([1, 2, 3], 2, 0), [3, 1, 2])
})

test("one answer goes to the items of a step with the same choices, never to a write", () => {
  const need = (index: number, more = {}, node = "ask") => ({ run: "r", flow: "f", node, index, request: { prompt: `${index}`, kind: "human", since: "t", fields: {}, options: [{ id: "yes", label: "Yes" }], ...more } }) as never
  const all = [need(0), need(1), need(2, { options: [{ id: "no", label: "No" }] }), need(3, {}, "other")]
  assert.deepEqual(alikeNeeds(all[0]!, all).map((n) => n.index), [1])
  const tools = [need(0, { kind: "tool" }), need(1, { kind: "tool" })]
  assert.deepEqual(alikeNeeds(tools[0]!, tools), [])
})
