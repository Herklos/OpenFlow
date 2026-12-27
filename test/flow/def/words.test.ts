import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate, renderTemplate } from "../../../src/flow/def/index.ts"
import { errors, parse } from "./fixture.ts"

const scope = {
  rows: [{ name: "Pen", price: 1234.5, currency: "JPY", due: "2026-03-05", note: "a\nb" }, { name: "Ink", price: "soon", due: null }],
  a: [1, { x: 1 }, 2, 2], b: [{ x: 1 }], nothing: null, empty: "",
}
const is = (expression: string, expected: unknown) => assert.deepEqual(evaluate(expression, scope), expected, expression)

test("lines and money write values for a person", () => {
  is("lines(rows, '- {name}: {price:money EUR} by {due:date}{gone}')", "- Pen: 1,234.50 EUR by 5 Mar 2026\n- Ink: soon by ")
  is("lines(rows, '{price:money currency}|{note}|{ x }')", "1,235 JPY|a b|{ x }\nsoon||{ x }")
  is("lines(['a', 'b'], '* {.}')", "* a\n* b")
  is("lines(rows, '{name}: {note|no note}, {price:money EUR|free}')", "Pen: a b, 1,234.50 EUR\nInk: no note, soon")
  is("lines(nothing, '{name}')", "")
  is("money(-3, 'EUR')", "-3.00 EUR")
  is("money(nothing, 'EUR')", null)
  is("money(2, empty)", "2.00")
  is("money(2, 'eur')", "2.00 EUR")
  is("money(2, 'euros')", "2.00 euros")
  assert.throws(() => evaluate("money('2', 'EUR')", scope), /money\(\) needs a number/)
  assert.equal(renderTemplate("Due: {{ lines(rows, '{name}}}') }}", scope), "Due: Pen}}\nInk}}")
})

test("or, difference and count", () => {
  is("or(nothing, empty, [], 0, 1)", 0)
  is("or(nothing, empty)", null)
  is("difference(a, b)", [1, 2, 2])
  is("difference(a, nothing)", [1, { x: 1 }, 2, 2])
  is("count(rows, 'name', 'Ink')", 1)
  is("count(nothing, 'name', 'Ink')", 0)
})

test("an unquoted comma in an inline map says to quote the text", () => {
  const flow = parse("version: 1\ninputs:\n  name: { type: string, title: Name, as printed }\nnodes:\n  a: { type: set, values: {} }\n")
  assert.deepEqual(errors(flow), ['inputs.name.as printed: unknown key "as printed": quote text that has a comma'])
})

test("items that collect one path are warned about", () => {
  const warned = (node: string) => parse(`version: 1\nnodes:\n  a: { type: script, run: ls, for_each: "[1, 2]", ${node} }\n`).problems.filter((p) => p.severity === "warning").map((p) => p.path)
  assert.deepEqual(warned("artifacts: [out/a.md]"), ["nodes.a.artifacts.0"])
  assert.deepEqual(warned("artifacts: ['out/{{ index }}.md', 'out/{{ item }}.md']"), [])
  assert.deepEqual(warned("cwd: 'work/{{ item }}', artifacts: [out/a.md]"), [])
})
