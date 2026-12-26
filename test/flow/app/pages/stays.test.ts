import { test } from "node:test"
import assert from "node:assert/strict"
import { monthWeeks } from "../../../../apps/openflow/src/views/model/calendar.ts"
import { covers, stayDays, weekBars, type Stay } from "../../../../apps/openflow/src/views/model/stays.ts"

const stay = (key: string, from: string, to: string): Stay<string> => ({ entry: key, key, from, to })
const weeks = monthWeeks("2026-01", 1)
const look = (week: string[], stays: Stay<string>[]) => weekBars(week, stays).map((b) => [b.key, b.column, b.span, b.lane, b.before, b.after])

test("a stay is cut at the end of a week and carried on in the next", () => {
  const stays = [stay("a", "2026-01-09", "2026-01-13")]
  assert.deepEqual(look(weeks[1]!, stays), [["a", 4, 3, 0, false, true]])
  assert.deepEqual(look(weeks[2]!, stays), [["a", 0, 2, 0, true, false]])
  assert.deepEqual(look(weeks[3]!, stays), [])
})

test("stays that overlap lie under each other in one order, and a free lane is used again", () => {
  const stays = [stay("late", "2026-01-08", "2026-01-20"), stay("early", "2026-01-05", "2026-01-13"), stay("short", "2026-01-05", "2026-01-06"), stay("next", "2026-01-07", "2026-01-07")]
  assert.deepEqual(look(weeks[1]!, stays).map((b) => [b[0], b[3]]), [["early", 0], ["short", 1], ["next", 1], ["late", 1]])
  assert.deepEqual(look(weeks[2]!, stays).map((b) => [b[0], b[3]]), [["early", 0], ["late", 1]])
})

test("a stay longer than the month covers every week of it", () => {
  const bars = weeks.map((week) => weekBars(week, [stay("lease", "2025-06-01", "2026-12-31")])[0]!)
  assert.ok(bars.every((b) => b.column === 0 && b.span === 7 && b.before && b.after))
  assert.ok(covers(stay("x", "2026-01-01", "2026-01-01"), "2026-01-01"))
})

test("a list of days shows a stay once, on its first day in the month or in the list", () => {
  const stays = [stay("old", "2025-12-28", "2026-01-03"), stay("mid", "2026-01-10", "2026-02-02"), stay("gone", "2025-12-01", "2025-12-31"), stay("next", "2026-02-01", "2026-02-02")]
  const days = (start?: string) => [...stayDays(stays, "2026-01", start)].map(([day, list]) => [day, list.map((s) => s.key)])
  assert.deepEqual(days(), [["2026-01-01", ["old"]], ["2026-01-10", ["mid"]]])
  assert.deepEqual(days("2026-01-15"), [["2026-01-01", ["old"]], ["2026-01-15", ["mid"]]])
})
