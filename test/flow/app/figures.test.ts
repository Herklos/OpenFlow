import assert from "node:assert/strict"
import { test } from "node:test"
import { trimScreen } from "../../../apps/openflow/src/views/model/embed.ts"
import { chartTitle, columns, figureItems, leftOut, rows, type Figures } from "../../../apps/openflow/src/views/model/figures.ts"

const EUR = { format: "money" as const, unit: "EUR" }
const group = (title: string, value: number | null, count = 1) => ({ id: title, title, value, count })

const screen = (more: Partial<Figures> = {}): Figures => ({
  type: "figures", owner: { kind: "domain", name: "d" }, id: "v", title: "Value", at: "2026-03-01T00:00:00.000Z", flows: [], problems: [],
  kind: { name: "deal", title: "Deals" }, total: 3, figures: [], by: { title: "Status" }, measure: { title: "Amount", look: EUR },
  groups: [group("Open", 200000), group("Won", 50000), group("Lost", -100000)], ...more,
})

test("figures are said as values, with nothing as None yet", () => {
  const items = figureItems(screen({ figures: [{ title: "Open", value: 150000, look: EUR }, { title: "Average", value: null, look: EUR }, { title: "Next", value: "2026-03-02", look: { format: "date" } }] }))
  assert.deepEqual(items.map((i) => i.value), ["€150,000", "None yet", "2 Mar 2026"])
})

test("bars across are shares of the largest, with the value as text", () => {
  assert.deepEqual(rows(screen()).map((r) => [r.name, r.value, r.share, r.negative ?? false]), [["Open", "€200,000", 1, false], ["Won", "€50,000", 0.25, false], ["Lost", "-€100,000", 0.5, true]])
})

test("few periods say their value above the bar, many have a scale instead", () => {
  const by = { title: "Expected close", every: "month" as const }
  const few = columns(screen({ by }))
  assert.equal(few.top, undefined)
  assert.equal(few.columns[0]!.label, "€200k")
  assert.equal(few.columns[0]!.detail, "€200,000, 1 record")
  const many = columns(screen({ by, groups: Array.from({ length: 20 }, (_, i) => group(`m${i}`, i)) }))
  assert.equal(many.top, "€19")
  assert.equal(many.columns[0]!.label, undefined)
  assert.equal(chartTitle(screen({ by })), "Amount by month (Expected close)")
  assert.equal(chartTitle(screen()), "Amount by status")
})

test("what the bars leave out is said", () => {
  assert.deepEqual(leftOut(screen({ by: { title: "Due", every: "week", undated: 1, earlier: 3 } })), ["3 records from earlier periods are not shown.", "1 record without a date is not in the bars."])
})

test("a dashboard block keeps the latest periods and the first groups", () => {
  const groups = Array.from({ length: 30 }, (_, i) => group(`g${i}`, i))
  const periods = trimScreen(screen({ by: { title: "Due", every: "month" }, groups }))
  assert.equal(periods.cut, true)
  assert.equal(periods.screen.type === "figures" && periods.screen.groups![0]!.id, "g18")
  const across = trimScreen(screen({ groups }))
  assert.equal(across.screen.type === "figures" && across.screen.groups!.at(-1)!.id, "g7")
  assert.equal(trimScreen(screen()).cut, false)
})

test("amounts in several currencies are said one by one, and the bars say which they leave out", () => {
  assert.equal(figureItems(screen({ figures: [{ title: "Open", value: null, look: EUR, amounts: [{ value: 100, unit: "EUR" }, { value: 20.5, unit: "USD" }] }] }))[0]!.value, "€100 and US$20.50")
  assert.deepEqual(leftOut(screen({ by: { title: "Status", others: [{ unit: "USD", count: 2 }] } })), ["2 records in USD are not in the bars."])
})
