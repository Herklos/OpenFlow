import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate } from "../../../src/flow/def/expr-eval.ts"
import { references } from "../../../src/flow/def/expr-parse.ts"
import { inZone } from "../../../src/flow/time/zone.ts"

const rows = [{ qty: 2, price: 1.5 }, { qty: 3, price: 10 }, { qty: 4 }, null]
const sum = (text: string, list: unknown = rows) => evaluate("sum_of(rows, text)", { rows: list, text, secret: { key: 7 } })

test("sum_of adds an expression over the keys of each row and leaves out what gives nothing", () => {
  assert.equal(sum("qty * price"), 33)
  assert.equal(sum("fields.party", [{ fields: { party: 4 } }, { fields: {} }]), 4)
  assert.equal(evaluate("sum_of(nothing, 'qty')", {}), 0)
  assert.equal(sum("qty", []), 0)
})

test("amounts add up as they are written", () => {
  const say = (text: string, scope = {}) => evaluate(text, scope)
  assert.equal(say("sum(x)", { x: [0.1, 0.2] }), 0.3)
  assert.equal(say("sum(debit) == sum(credit)", { debit: [1200.1, 33.2, 0.07], credit: [1233.37] }), true)
  assert.equal(say("sum(x)", { x: Array.from({ length: 10_000 }, () => 0.01) }), 100)
  assert.equal(say("sum(x)", { x: [12345678901234.56, 0.01] }), 12345678901234.57)
  assert.equal(say("sum(x)", { x: [1e21, 1, -1e21] }), 1)
  assert.equal(say("sum(x)", { x: [-0.3, 0.1, 0.2] }), 0)
  assert.equal(say("sum(x)", { x: [1e-12, 2e-12] }), 3e-12)
  assert.equal(say("sum(x)", { x: [9007199254740991, 0] }), 9007199254740991)
  assert.equal(say("sum(x)", { x: [1e308, 1e308] }), null)
  // Thirds have no last digit: they still make a whole.
  assert.equal(say("sum(x)", { x: [1 / 3, 1 / 3, 1 / 3] }), 1)
  assert.equal(say("avg(x)", { x: [0.1, 0.1, 0.1] }), 0.1)
  assert.equal(say("avg(x)", { x: [1, 0, 0] }), 1 / 3)
  assert.equal(sum("qty * price", [{ qty: 3, price: 0.1 }, { qty: 1, price: 0.7 }]), 1)
})

test("a key of a row never stands for a function, a name outside or a prototype", () => {
  assert.equal(sum("round(round, 0) + len(len)", [{ round: 1.4, len: "ab" }]), 3)
  // Neither the scope of the flow nor anything inherited is a name of a row.
  assert.equal(sum("secret.key", [{ qty: 1 }]), 0)
  assert.equal(sum("len(constructor)", [{ qty: 1 }]), 0)
  assert.equal(sum("len(__proto__)", [{ qty: 1 }]), 0)
  assert.equal(sum("__proto__", JSON.parse('[{"__proto__": 5}]')), 5)
})

test("sum_of says what is wrong, and bounds its work", () => {
  assert.throws(() => sum("qty", "text"), /sum_of\(\) needs a list of rows/)
  assert.throws(() => sum("qty", [1, 2]), /item 0 is not one; for a list of numbers use sum\(\)/)
  assert.throws(() => sum("qty", [{ qty: "2" }]), /needs a number from each row, and "qty" gives "2" for item 0/)
  assert.throws(() => sum(""), /needs the expression of a row/)
  assert.throws(() => sum("qty *"), /sum_of\(\): in "qty \*"/)
  for (const fn of ["sum_of(a, 'b')", "range(10000)", "matches('contact', 'x')"]) assert.throws(() => sum(`len(${fn})`), /cannot be used for each row/)
  assert.throws(() => sum(`1 ${"+ 1".repeat(600)}`), /at most 1000 characters/)
  assert.throws(() => sum("qty", Array.from({ length: 10_001 }, () => ({ qty: 1 }))), /at most 10000 items/)
})

test("a mistake in a text that is written out is found without running", () => {
  assert.throws(() => references("sum_of(nodes.a.output, 'qty * ')"), /sum_of\(\)/)
  assert.throws(() => references("sum_of(nodes.a.output, 'rond(qty)')"), /unknown function "rond"/)
  assert.deepEqual(references("sum_of(nodes.a.output, 'qty')"), ["nodes.a.output"])
  assert.deepEqual(references("sum_of(nodes.a.output, inputs.how)"), ["nodes.a.output", "inputs.how"])
})

test("groups keeps the order met, the value as key, and one group for what has none", () => {
  const list = [{ by: "b", n: 1 }, { by: 2, n: 2 }, { n: 3 }, { by: "b", n: 4 }, { by: "", n: 5 }, { by: "2", n: 6 }]
  const found = evaluate("groups(list, 'by')", { list }) as { key: unknown; items: { n: number }[] }[]
  assert.deepEqual(found.map((g) => [g.key, g.items.map((i) => i.n)]), [["b", [1, 4]], [2, [2]], [null, [3, 5]], ["2", [6]]])
  assert.deepEqual(evaluate("groups(none, 'by')", {}), [])
  assert.throws(() => evaluate("groups('x', 'by')", {}), /groups\(\) needs a list/)
})

test("{starts:time} writes the day and the clock of the zone; a day has no clock, other text stays", () => {
  const said = (starts: unknown) => inZone("Europe/Paris", () => evaluate("lines([starts], '{.:time}')", { starts }))
  assert.equal(said("2026-03-05T14:30"), "5 Mar 2026, 14:30")
  assert.equal(said("2026-03-05T14:30:00Z"), "5 Mar 2026, 15:30")
  assert.equal(said("2026-03-05"), "5 Mar 2026")
  assert.equal(said("soon"), "soon")
})
