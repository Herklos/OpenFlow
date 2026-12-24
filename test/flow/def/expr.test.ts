import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { test } from "node:test"
import { evaluate, parseExpression, references, renderTemplate } from "../../../src/flow/def/index.ts"

const scope = {
  inputs: { n: 3, s: "a'b \"c\"\nd $(x) `y` \\z", list: [1, 2], obj: { a: 1 } },
  nodes: { "run-tests": { output: { ok: true, verdict: "accept" } } },
}
const ev = (expression: string) => evaluate(expression, scope)

test("precedence and associativity", () => {
  assert.equal(ev("1 + 2 * 3"), 7)
  assert.equal(ev("(1 + 2) * 3"), 9)
  assert.equal(ev("10 - 3 - 2"), 5)
  assert.equal(ev("7 % 4 + -2"), 1)
  assert.equal(ev("1 + 1 == 2 && 2 < 3 || false"), true)
  assert.equal(ev("false || true && false"), false)
  assert.equal(ev("!false == true"), true)
  assert.equal(ev("false ? 1 : true ? 2 : 3"), 2)
  assert.equal(ev("1 < 2 == 3 > 2"), true)
  assert.equal(ev("2 in [1, 2] && 'b' in 'abc' && 'a' in inputs.obj"), true)
})

test("short-circuit returns operands and skips the rest", () => {
  const huge = { a: "x".repeat(3_000_000) }
  assert.equal(evaluate("false && (a + a)", huge), false)
  assert.equal(evaluate("true || (a + a)", huge), true)
  assert.throws(() => evaluate("a + a", huge), /too large/)
  assert.equal(ev("null || 'x'"), "x")
  assert.equal(ev("1 && 2"), 2)
  assert.equal(evaluate("default('v', a + a)", huge), "v")
})

test("paths, null and types", () => {
  assert.equal(ev("inputs.missing.deeper[0].x"), null)
  assert.equal(ev("nope"), null)
  assert.equal(ev("nodes.run-tests.output.ok"), true)
  assert.equal(ev("nodes['run-tests'].output['verdict']"), "accept")
  assert.equal(ev("inputs.list[1]"), 2)
  assert.equal(ev("inputs.list[5]"), null)
  assert.equal(ev("inputs.list[-1]"), null)
  assert.equal(ev("inputs.list.length"), 2)
  assert.equal(ev("inputs.list == [1, 2]"), true)
  assert.equal(ev("1 == '1'"), false)
  assert.equal(ev("'a' < 1"), false)
  assert.equal(ev("1 / 0"), null)
  assert.equal(ev("'n=' + inputs.n"), "n=3")
})

test("prototype and host access give nothing", () => {
  for (const e of ["inputs.__proto__", "inputs.constructor", "inputs['prototype']", "constructor", "__proto__", "inputs.list.constructor", "'x'.constructor", "inputs.list.map", "inputs.obj.toString", "'toString' in inputs"]) {
    assert.ok(ev(e) === null || ev(e) === false, e)
  }
  assert.equal(evaluate("a.__proto__.x", { a: JSON.parse('{"__proto__": {"x": 1}}') }), 1)
  assert.equal(Object.hasOwn(Object.prototype, "x"), false)
  for (const e of ["constructor()", "a = 1", "process.exit()", "x => x", "toString(1)"]) assert.throws(() => parseExpression(e), e)
})

test("functions", () => {
  const cases: [string, unknown][] = [
    ["len('abc') + len([1]) + len(inputs.obj) + len(null)", 5], ["contains([1, 2], 2)", true], ["starts_with('abc', 'ab')", true], ["ends_with('abc', 'bc')", true],
    ["upper('a') + lower('B') + trim('  c ')", "Abc"], ["join(split('a,b', ','), '-')", "a-b"], ["default(null, 4)", 4], ["default(false, 4)", false],
    ["parse_json(json(inputs.obj)).a", 1], ["parse_json('{')", null], ["keys(inputs.obj)", ["a"]], ["first([1, 2]) + last([1, 2])", 3], ["slice('abcd', 1, 3)", "bc"], ["slice([1, 2, 3], -1)", [3]],
  ]
  for (const [expression, expected] of cases) assert.deepEqual(ev(expression), expected, expression)
  assert.throws(() => parseExpression("len()"), /argument/)
})

test("bad and oversized input is refused without overflowing", () => {
  for (const e of ["", "1 +", "(1", "'a", "a..b", "1 2", "[1,]", "@"]) assert.throws(() => parseExpression(e), { name: "ExprError" }, e)
  for (const e of ["(".repeat(3000) + "1", "!".repeat(3000) + "1", "1" + "+1".repeat(1500), "a" + ".b".repeat(1500), "1".repeat(5000)]) {
    assert.throws(() => parseExpression(e), { name: "ExprError" })
  }
})

test("references", () => {
  assert.deepEqual(references("nodes.a.output.x == inputs.y || len(run.id) > 0"), ["nodes.a.output.x", "inputs.y", "run.id"])
  assert.deepEqual(references("nodes['a'].output[inputs.k].z"), ["inputs.k", "nodes.a.output"])
  assert.deepEqual(references("'inputs.no' + 1"), [])
})

test("templates keep types for a whole string and print otherwise", () => {
  assert.equal(renderTemplate("{{ inputs.n }}", scope), 3)
  assert.deepEqual(renderTemplate({ a: ["{{ inputs.list }}", "x={{ inputs.list }} y={{ nope }}."] }, scope), { a: [[1, 2], "x=[1,2] y=."] })
  assert.equal(renderTemplate("{{ '}}' }}!", scope), "}}!")
  assert.equal(renderTemplate("{{ nope }}", scope), null)
  assert.equal(renderTemplate("a {{ inputs.n }} b", { inputs: { n: "{{ inputs.n }}" } }), "a {{ inputs.n }} b")
  assert.throws(() => renderTemplate("{{ 1", scope), /not closed/)
})

test("shell values survive a real shell unchanged", () => {
  const command = renderTemplate("printf %s {{ inputs.s }}", scope, { shell: true }) as string
  assert.equal(execFileSync("sh", ["-c", command], { encoding: "utf8" }), scope.inputs.s)
  assert.equal(renderTemplate("{{ inputs.n }}", scope, { shell: true }), "'3'")
  assert.equal(renderTemplate("x {{ nope }}", scope, { shell: true }), "x ''")
  assert.equal(renderTemplate("{{ raw('a b') }}", scope, { shell: true }), "a b")
  const nested = renderTemplate('echo "$(printf %s {{ inputs.s }})"', scope, { shell: true }) as string
  assert.equal(execFileSync("sh", ["-c", nested], { encoding: "utf8" }), scope.inputs.s + "\n")
})

test("shell mode refuses places where quoting does not protect", () => {
  const unsafe = ['echo "{{ inputs.s }}"', "echo 'a {{ inputs.s }}'", "echo ${{ inputs.s }}", "echo \\{{ inputs.s }}", "cat <<EOF\n{{ inputs.s }}\nEOF", "cat <<'EOF'\n{{ inputs.s }}\nEOF", "ls # {{ inputs.s }}", "echo $'a\\'' {{ inputs.s }} '", 'echo "`echo`{{ inputs.s }}"']
  for (const source of unsafe) assert.throws(() => renderTemplate(source, scope, { shell: true }), /cannot be quoted/, source)
  const safe = ["echo \"a\" {{ inputs.n }} 'b'", "cat <<EOF\nx\nEOF\necho {{ inputs.n }}", "echo a#b {{ inputs.n }}", "# it's\necho {{ inputs.n }}", "echo \\\" {{ inputs.n }}", 'echo "{{ raw(inputs.n) }}"']
  for (const source of safe) assert.doesNotThrow(() => renderTemplate(source, scope, { shell: true }), source)
})

test("in a prompt, a line that holds only an empty placeholder is left out", () => {
  const scope = { inputs: { a: "", b: "x" } }
  const render = (source: string) => renderTemplate(source, scope, { text: true })
  assert.equal(render("one\n{{ inputs.a }}\ntwo"), "one\ntwo")
  assert.equal(render("one\n  {{ inputs.a }}  \n{{ inputs.a }}\ntwo\n"), "one\ntwo\n")
  assert.equal(render("one\n{{ inputs.a }}"), "one")
  assert.equal(render("one\n{{ inputs.a }}\n"), "one\n")
  assert.equal(render("{{ inputs.a }}\ntwo"), "two")
  assert.equal(render("one {{ inputs.a }}\n{{ inputs.b }}\n{{ inputs.a }}{{ inputs.a }}\ntwo"), "one \nx\n\ntwo")
  assert.equal(renderTemplate("one\n{{ inputs.a }}\ntwo", scope), "one\n\ntwo")
})

test("an index may be written after a dot", () => {
  const scope = { list: [["a", "b"], { name: "n" }] }
  assert.equal(evaluate("list.0.1", scope), "b")
  assert.equal(evaluate("list.1.name", scope), "n")
  assert.equal(renderTemplate("{{ list.0.0 }}!", scope), "a!")
})
