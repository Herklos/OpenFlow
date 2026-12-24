import assert from "node:assert/strict"
import { test } from "node:test"
import { nextMatch, parseCron } from "../../../src/flow/host/cron.ts"

const at = (month: number, day: number, hour = 0, minute = 0) => new Date(2026, month - 1, day, hour, minute)
const next = (expr: string, after: Date) => nextMatch(parseCron(expr), after, new Date(2030, 0, 1))
const set = (values: Set<number>) => [...values].sort((a, b) => a - b)

test("fields take values, lists, ranges and steps", () => {
  const c = parseCron("1,5,10-12 */6 1-10/3 6/2 1-5")
  assert.deepEqual(set(c.minute), [1, 5, 10, 11, 12])
  assert.deepEqual(set(c.hour), [0, 6, 12, 18])
  assert.deepEqual(set(c.day), [1, 4, 7, 10])
  assert.deepEqual(set(c.month), [6, 8, 10, 12])
  assert.deepEqual(set(c.weekday), [1, 2, 3, 4, 5])
  assert.deepEqual(set(parseCron("* * * * 7").weekday), [0])
  for (const bad of ["60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "a * * * *", "* * * *", "1,, * * * *"]) {
    assert.throws(() => parseCron(bad), /cron/, bad)
  }
})

test("next match is strictly later, in local time", () => {
  assert.deepEqual(next("*/15 * * * *", at(1, 1, 10, 15)), at(1, 1, 10, 30))
  assert.deepEqual(next("30 9 * * *", at(1, 1, 10)), at(1, 2, 9, 30))
  assert.deepEqual(next("0 0 1 3 *", at(3, 1)), new Date(2027, 2, 1))
  assert.deepEqual(next("0 0 29 2 *", at(1, 1)), new Date(2028, 1, 29))
  assert.equal(next("0 0 31 2 *", at(1, 1)), undefined)
  assert.equal(nextMatch(parseCron("30 9 * * *"), at(1, 1, 10), at(1, 2, 9, 29)), undefined)
})

test("day of month and day of week: either when both are set, both otherwise", () => {
  // 2026-01-01 is a Thursday.
  assert.deepEqual(next("0 0 13 * 1", at(1, 1)), at(1, 5))
  assert.deepEqual(next("0 0 13 * 1", at(1, 12)), at(1, 13))
  assert.deepEqual(next("0 0 13 * *", at(1, 1)), at(1, 13))
  assert.deepEqual(next("0 0 * * 1", at(1, 1)), at(1, 5))
  assert.deepEqual(next("0 0 */2 * 1", at(1, 1)), at(1, 5))
})
