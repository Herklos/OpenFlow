import { test } from "node:test"
import assert from "node:assert/strict"
import { byDay, isMonth, monthWeeks, nearestMonth, sameDay, shiftDay, shiftMonth, weekStart } from "../../../apps/openflow/src/views/model/calendar.ts"
import { screenHref, trimScreen } from "../../../apps/openflow/src/views/model/embed.ts"
import type { ScreenCard, ScreenPayload } from "../../../src/flow/web/contract.ts"

const base = { owner: { kind: "domain" as const, name: "a b" }, id: "s", title: "S", at: "", flows: [], problems: [] }

test("a month grid is whole weeks, starting on the reader's first day", () => {
  const monday = monthWeeks("2026-02", 1)
  assert.deepEqual([monday.length, monday[0]![0], monday.at(-1)![6]], [5, "2026-01-26", "2026-03-01"])
  const sunday = monthWeeks("2026-02", 0)
  assert.deepEqual([sunday.length, sunday[0]![0], sunday.at(-1)![6]], [4, "2026-02-01", "2026-02-28"])
  assert.ok(monthWeeks("2026-03", 1).flat().every((day, i, all) => i === 0 || day === shiftDay(all[i - 1]!, 1)))
})

test("months and days move across year ends and short months", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01")
  assert.equal(shiftMonth("2026-01", -1), "2025-12")
  assert.equal(shiftDay("2028-02-28", 1), "2028-02-29")
  assert.equal(sameDay("2026-01-31", "2026-02"), "2026-02-28")
  assert.ok(isMonth("2026-09"))
  assert.ok(!isMonth("2026-13") && !isMonth(undefined))
})

test("an empty month points to the next one with something, else the last one before", () => {
  const days = ["2026-01-03", "2027-03-20", "2027-05-01"]
  assert.equal(nearestMonth(days, "2026-12"), "2027-03")
  assert.equal(nearestMonth(days, "2027-06"), "2027-05")
  assert.equal(nearestMonth([], "2027-06"), undefined)
})

test("the week starts by locale, on Monday when nothing says otherwise", () => {
  assert.equal(weekStart("en-US"), 0)
  assert.equal(weekStart("fr-FR"), 1)
  assert.equal(weekStart("not a locale!"), 1)
})

test("a day lists what waits first, then the other runs, then planned starts by time", () => {
  const item = (run: string, waiting: boolean) => ({ run, flow: "f", status: "running" as const, waiting, day: "2026-01-02" })
  const days = byDay([item("r1", false), item("r2", true)], [{ flow: "f", day: "2026-01-02", at: "2026-01-02T18:00:00Z" }, { flow: "f", day: "2026-01-02", at: "2026-01-02T09:00:00Z" }])
  assert.deepEqual(days.get("2026-01-02")!.map((e) => (e.kind === "run" ? e.run.run : e.plan.at.slice(11, 13))), ["r2", "r1", "09", "18"])
})

test("a block cuts long lists, keeps what waits, and says that it did", () => {
  const card = (run: string, waiting = false) => ({ run, waiting }) as ScreenCard
  const board: ScreenPayload = { ...base, type: "board", card: [], columns: [{ id: "c", title: "C", count: 5, cards: [card("1"), card("2"), card("3"), card("4"), card("5", true)] }] }
  const cut = trimScreen(board)
  assert.ok(cut.cut && cut.screen.type === "board")
  assert.deepEqual(cut.screen.columns[0]!.cards.map((c) => c.run), ["5", "1", "2"])
  const bars = Array.from({ length: 200 }, (_, i) => card(String(i)))
  const line = trimScreen({ ...base, type: "timeline", days: 7, from: "", to: "", total: 200, bars })
  assert.ok(line.cut && line.screen.type === "timeline" && line.screen.bars.length === 8)
  assert.equal(trimScreen({ ...base, type: "needs", needs: [] }).cut, false)
})

test("a block links to its own screen", () => {
  assert.equal(screenHref(base.owner, { screen: "q 1", width: "half", id: "q 1", title: "Q", type: "board" }), "/domain?name=a%20b&screen=q%201")
})
