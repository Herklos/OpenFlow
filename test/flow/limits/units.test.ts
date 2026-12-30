import assert from "node:assert/strict"
import { test } from "node:test"
import { renderFigures } from "../../../src/flow/cli/figures.ts"
import { loadConfig, loadDomains, loadFlows, parseDomain } from "../../../src/flow/def/index.ts"
import { evaluate } from "../../../src/flow/def/expr-eval.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { queryRecords } from "../../../src/flow/records/list.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { resolveScreen, screenData } from "../../../src/flow/screens/index.ts"
import { project } from "../run/helpers.ts"

const kindOf = (amount: string, more = "") => `version: 1
prefix: INV
statuses: [ { id: open }, { id: paid, done: true } ]
fields:
  amount: { type: number, format: money, unit: EUR${amount} }
  currency: { type: string }
  on: { type: string, format: date }${more}
`

function setup(rows: Record<string, unknown>[], screen: string) {
  const p = project({ work: "version: 1\nnodes:\n  ask: { type: human, prompt: ok }\n" })
  p.write(".flows/kinds/invoice.yaml", kindOf(", unit_from: currency"))
  const kinds = loadKinds(p.root)
  assert.deepEqual(kinds[0]!.problems, [])
  rows.forEach(({ status = "open", ...fields }, i) => createRecord({ root: p.root, kinds, by: "owner", now: new Date("2026-03-01T10:00:00Z") }, "invoice", { fields: { title: `I${i + 1}`, status, ...fields } as never }))
  const source = `version: 1\nflows: [work]\nscreens:\n  - { id: v, type: figures, kind: invoice, ${screen} }\n`
  p.write(".flows/domains/team.yaml", source)
  const config = loadConfig(p.root).config
  const flows = loadFlows(p.root, config)
  const parsed = parseDomain(source, "team", flows, p.root)
  assert.deepEqual(parsed.problems, [])
  const data = screenData({ root: p.root, config, flows, domains: loadDomains(p.root, flows), runs: [] })
  const shown = resolveScreen(data, { kind: "domain", name: "team" }, parsed.def!.screens[0]!, ["work"]) as Extract<ReturnType<typeof resolveScreen>, { type: "figures" }>
  return { shown, find: (where: string) => queryRecords(p.root, kinds, { kind: "invoice", where }).records.map((r) => r.title) }
}

const MIXED = [
  { amount: 100, currency: "USD", on: "2026-01-05" }, { amount: 100, currency: "EUR", on: "2026-01-06" }, { amount: 5, on: "2026-02-01" },
  { amount: 7, currency: "usd ", status: "paid" }, { amount: 1, currency: "€", status: "paid" }, { currency: "USD" },
]

test("amounts in two currencies are never one total", () => {
  const { shown } = setup(MIXED, "figures: [{ title: Total, of: amount }, { title: Largest, of: amount, as: max }, { title: Paid in 2026, of: amount, where: \"record.on > '2026-01-31'\" }, { title: Count }]")
  assert.deepEqual(shown.figures.map((f) => [f.value, f.amounts]), [
    [null, [{ value: 106, unit: "EUR" }, { value: 107, unit: "USD" }]], [null, [{ value: 100, unit: "EUR" }, { value: 100, unit: "USD" }]], [5, undefined], [6, undefined],
  ])
  assert.match(renderFigures(shown, 80)[0]!, /^Total\s+€106\.00 and US\$107\.00$/)
})

test("one currency that is not the kind's is named as it is", () => {
  const { shown } = setup([{ amount: 3, currency: "USD" }, { amount: 4, currency: "USD" }], "figures: [{ title: Total, of: amount }], by: status, measure: { of: amount }")
  assert.deepEqual([shown.figures[0]!.value, shown.figures[0]!.look.unit, shown.measure!.look.unit, shown.by!.others], [7, "USD", "USD", undefined])
})

test("bars show one currency, say what is left out, and open the records they stand for", () => {
  const { shown, find } = setup(MIXED, "by: status, measure: { of: amount }")
  assert.deepEqual(shown.groups!.map((g) => [g.id, g.value]), [["open", 105], ["paid", 1]])
  assert.deepEqual(shown.by!.others, [{ unit: "USD", count: 2 }])
  assert.deepEqual(find(shown.groups![1]!.where!), ["I5"])
  assert.ok(renderFigures(shown, 80).includes("2 in USD not shown"))
  const months = setup(MIXED, "by: { field: on, every: month }, measure: { of: amount }").shown
  assert.deepEqual(months.groups!.map((g) => g.value), [100, 5])
})

test("unit_from is checked, and a kind that has a currency without it is told", () => {
  const p = project({})
  const said = (source: string) => { p.write(".flows/kinds/invoice.yaml", source); return loadKinds(p.root)[0]!.problems.map((x) => `${x.severity} ${x.path}: ${x.message}`).join("\n") }
  assert.match(said(kindOf(", unit_from: curency")), /^error fields\.amount\.unit_from: names no text field of this kind, did you mean "currency"\?$/)
  assert.match(said(kindOf(", unit_from: 3")), /error fields\.amount\.unit_from: names the text field/)
  assert.match(said(kindOf(", unit_from: currency", "\n  code: { type: string, unit_from: currency }")), /only goes with `type: number`/)
  assert.match(said(kindOf("")), /^warning fields\.amount: .*unit_from: currency/)
})

test("totals() and xml()", () => {
  const rows = [{ f: { a: 0.1, c: "USD" } }, { f: { a: 0.2, c: "usd" } }, { f: { a: 5, c: null } }, { f: { a: null, c: "GBP" } }]
  assert.deepEqual(evaluate("totals(rows, 'f.a', 'f.c', 'EUR')", { rows }), [{ currency: "USD", amount: 0.3, count: 2 }, { currency: "EUR", amount: 5, count: 1 }])
  assert.equal(evaluate("lines(totals(rows, 'f.a', 'f.c', 'EUR'), '{amount:money currency}')", { rows }), "0.30 USD\n5.00 EUR")
  // A currency with three decimals keeps them.
  assert.deepEqual(evaluate("totals(rows, 'a', 'c')", { rows: [{ a: 1.255, c: "KWD" }, { a: 0.1, c: "KWD" }, { a: 1.005, c: "EUR" }] }), [{ currency: "KWD", amount: 1.355, count: 2 }, { currency: "EUR", amount: 1.01, count: 1 }])
  assert.deepEqual(evaluate("totals(none, 'a', 'c')", { none: null }), [])
  assert.throws(() => evaluate("totals([{'a': 'x'}], 'a', 'c')", {}))
  assert.equal(evaluate("xml(x)", { x: "Brown & Sons <\"Ltd\"> 'é\u0001" }), "Brown &amp; Sons &lt;&quot;Ltd&quot;&gt; &apos;é")
  assert.equal(evaluate("xml(x)", { x: null }), "")
  assert.equal(evaluate("lines(['a & b'], '<n>{.:xml}</n>')", {}), "<n>a &amp; b</n>")
})
