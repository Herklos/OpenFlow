import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadDomains, loadFlows, parseDomain } from "../../../src/flow/def/index.ts"
import { renderFigures } from "../../../src/flow/cli/figures.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord } from "../../../src/flow/records/write.ts"
import { periodAfter, periodStart, periodTitle } from "../../../src/flow/screens/figures.ts"
import { resolveScreen, screenData } from "../../../src/flow/screens/index.ts"
import { project } from "../run/helpers.ts"

const DEAL = `version: 1
title: Deals
prefix: DEAL
statuses: [ { id: discovery }, { id: proposal, title: Proposal sent }, { id: lost, done: true } ]
fields:
  company: { type: string }
  amount: { type: number, format: money, unit: EUR }
  close_on: { type: string, title: Expected close, format: date }
  note: { type: string, format: markdown }
  tags: { type: json }
  parent: { type: link, kind: deal }
`

const WORK = `version: 1
nodes:
  ask: { type: human, prompt: ok }
`

function setup(screens: string, deals: Record<string, unknown>[] = []) {
  const p = project({ work: WORK })
  p.write(".flows/kinds/deal.yaml", DEAL)
  const kinds = loadKinds(p.root)
  deals.forEach(({ status, ...fields }, i) => {
    createRecord({ root: p.root, kinds, by: "owner", now: new Date("2026-03-01T10:00:00.000Z") }, "deal", { fields: { title: `D${i + 1}`, ...(status ? { status } : {}), ...fields } as never })
  })
  const config = loadConfig(p.root).config
  const flows = loadFlows(p.root, config)
  const parsed = parseDomain(`version: 1\nflows: [work]\nscreens:\n${screens}`, "team", flows, p.root)
  const problems = parsed.problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`)
  p.write(".flows/domains/team.yaml", `version: 1\nflows: [work]\nscreens:\n${screens}`)
  const data = screenData({ root: p.root, config, flows, domains: loadDomains(p.root, flows), runs: [] })
  const screen = (id: string) => {
    const found = parsed.def!.screens.find((s) => s.id === id)!
    return resolveScreen(data, { kind: "domain", name: "team" }, found, ["work"]) as Extract<ReturnType<typeof resolveScreen>, { type: "figures" }>
  }
  return { problems, screen, parsed }
}

const DEALS = [
  { amount: 100, company: "a", close_on: "2026-01-15" },
  { amount: 50, company: "b", close_on: "2026-03-01", status: "proposal" },
  { company: "b" },
  { amount: 999, company: "c", close_on: "2026-03-31", status: "lost" },
]

test("figures parse with defaults", () => {
  const { problems, parsed } = setup(`  - { id: v, type: figures, kind: deal, figures: [{ title: Open, of: amount }, { title: Deals }], by: status }\n`)
  assert.deepEqual(problems, [])
  const screen = parsed.def!.screens[0]!
  assert.equal(screen.type, "figures")
  if (screen.type !== "figures") return
  assert.deepEqual(screen.figures, [{ title: "Open", as: "sum", of: "amount" }, { title: "Deals", as: "count" }])
  assert.deepEqual([screen.by, screen.measure], [{ field: "status" }, { as: "count" }])
})

test("figures mistakes are named", () => {
  const { problems } = setup(`  - id: v
    type: figures
    kind: deal
    where: "record.amont > 1"
    figures:
      - { title: A, of: company }
      - { title: B, of: amont, as: average }
      - { of: amount, as: count }
      - { title: D, as: sum }
      - { title: E, of: close_on, as: sum }
      - { title: F, as: median }
      - { title: G }
    by: note
    measure: { of: close_on, as: max }
  - { id: w, type: figures, kind: deal, by: { field: company, every: month } }
  - { id: x, type: figures, kind: deal, by: tags, extra: 1 }
  - { id: y, type: figures, kind: dea }
  - { id: z, type: figures, kind: deal, measure: { of: amount } }
`)
  const text = problems.join("\n")
  for (const expected of [
    /at most 6 figures/, /screens\.0\.where: no field "amont"/, /figures\.0\.of: "company" is not a number field/,
    /figures\.1\.of: kind "deal" has no field "amont". Did you mean "amount"|figures\.1\.of: kind "deal" has no field "amont"/,
    /figures\.2\.title: is required/, /figures\.2\.of: count takes no field/, /figures\.3\.of: is required with `as: sum`/,
    /figures\.4\.of: "close_on" is not a number field/, /figures\.5\.as:/, /screens\.0\.by: "note" cannot be grouped by/,
    /measure\.of: "close_on" is not a number field/, /screens\.1\.by: `every` needs a date field/, /screens\.2\.by: "tags" cannot/,
    /screens\.2\.extra/, /unknown kind "dea"/, /screens\.4\.measure: needs `by`/,
  ]) assert.match(text, expected)
})

test("sums, averages, dates and an average of nothing", () => {
  const { screen } = setup(`  - id: v
    type: figures
    kind: deal
    where: "record.status != 'lost'"
    figures:
      - { title: Open amount, of: amount }
      - { title: Average, of: amount, as: average }
      - { title: Deals }
      - { title: Nothing, of: amount, as: average, where: "record.company == 'zz'" }
      - { title: Sum of nothing, of: amount, where: "record.company == 'zz'" }
      - { title: First close, of: close_on, as: min }
    by: status
    measure: { of: amount }
`, DEALS)
  const v = screen("v")
  assert.equal(v.total, 3)
  assert.deepEqual(v.figures.map((f) => f.value), [150, 75, 3, null, 0, "2026-01-15"])
  assert.deepEqual(v.figures[0]!.look, { format: "money", unit: "EUR" })
  assert.deepEqual(v.figures[5]!.look, { format: "date" })
  // The kind's order; a status with nothing under the filter has no bar.
  assert.deepEqual(v.groups!.map((g) => [g.title, g.value, g.count]), [["Discovery", 100, 2], ["Proposal sent", 50, 1]])
  assert.equal(v.groups![0]!.where, `(record.status != 'lost') && (record.status == "discovery")`)
  assert.deepEqual([v.by, v.measure], [{ title: "Status" }, { title: "Amount", look: { format: "money", unit: "EUR" } }])
})

test("periods have the gaps between them, and records without a date are said", () => {
  const { screen } = setup(`  - { id: v, type: figures, kind: deal, by: close_on, measure: { of: amount } }\n`, DEALS)
  const v = screen("v")
  assert.deepEqual(v.figures.map((f) => [f.title, f.value]), [["Deals", 4]])
  assert.deepEqual(v.by, { title: "Expected close", every: "month", undated: 1 })
  assert.deepEqual(v.groups!.map((g) => [g.title, g.value, g.count]), [["Jan 2026", 100, 1], ["Feb 2026", 0, 0], ["Mar 2026", 1049, 2]])
  assert.equal(v.groups![1]!.where, `record.close_on >= "2026-02-01" && record.close_on < "2026-03-01"`)
})

test("only the latest sixty periods are shown", () => {
  const { screen } = setup(`  - { id: v, type: figures, kind: deal, by: { field: close_on, every: week } }\n`, [{ close_on: "2020-01-01" }, { close_on: "2026-03-01" }])
  const v = screen("v")
  assert.equal(v.groups!.length, 60)
  assert.equal(v.by!.earlier, 1)
})

test("periods start on the first day of the week, quarter and year", () => {
  assert.equal(periodStart("2026-03-01", "week"), "2026-02-23")
  assert.equal(periodStart("2026-05-20", "quarter"), "2026-04-01")
  assert.equal(periodStart("2026-05-20", "year"), "2026-01-01")
  assert.equal(periodAfter("2026-12-01", "month"), "2027-01-01")
  assert.equal(periodAfter("2026-10-01", "quarter"), "2027-01-01")
  assert.equal(periodTitle("2026-04-01", "quarter"), "Q2 2026")
  assert.equal(periodTitle("2026-02-23", "week"), "23 Feb 2026")
})

test("after twenty groups the rest is Other, measured over its records", () => {
  const many = Array.from({ length: 23 }, (_, i) => ({ company: `c${String(i).padStart(2, "0")}`, amount: 100 - i }))
  const { screen } = setup(`  - { id: v, type: figures, kind: deal, by: company, measure: { of: amount, as: average } }\n`, [...many, { amount: 1 }])
  const v = screen("v")
  assert.equal(v.groups!.length, 21)
  assert.equal(v.groups![0]!.title, "c00")
  const other = v.groups![20]!
  assert.deepEqual([other.title, other.count, other.value, other.where], ["Other", 4, 59.5, undefined])
})

test("links are grouped under the title of the record, and nothing matching says what is hidden", () => {
  const { screen } = setup(`  - { id: v, type: figures, kind: deal, by: parent }\n  - { id: none, type: figures, kind: deal, where: "record.amount > 5000" }\n`, [{}, { parent: "DEAL-1" }])
  assert.deepEqual(screen("v").groups!.map((g) => g.title), ["D1", "None"])
  assert.deepEqual([screen("none").total, screen("none").hidden, screen("none").figures], [0, 2, []])
})

test("figures in a terminal", () => {
  const { screen } = setup(`  - { id: v, type: figures, kind: deal, figures: [{ title: Open amount, of: amount }], by: status, measure: { of: amount } }\n`, DEALS)
  const lines = renderFigures(screen("v"), 80)
  assert.equal(lines[0], "Open amount  €1,149.00")
  assert.equal(lines[2], "Amount by status")
  assert.match(lines[3]!, /^Discovery +#+ +€100\.00$/)
})
