import { test } from "node:test"
import assert from "node:assert/strict"
import { addressOf, sameWeek, settingsOf, weekError, weekFrom, weekOf } from "../../../../apps/openflow/src/settings/calendar/model.ts"

test("a project that says nothing works Monday to Friday, and a week is written in order", () => {
  const usual = weekOf(null)
  assert.deepEqual(settingsOf(usual), { days: ["mon", "tue", "wed", "thu", "fri"], holidays: [], hours: null })
  const mine = { ...usual, days: ["sat", "tue"], holidays: ["2027-01-01", "2026-12-25"], limited: true, from: "08:30", to: "12:00" }
  assert.deepEqual(settingsOf(mine), { days: ["tue", "sat"], holidays: ["2026-12-25", "2027-01-01"], hours: "08:30-12:00" })
  assert.ok(sameWeek(weekOf(settingsOf(mine)), mine) && !sameWeek(usual, mine))
})

test("a week without days or with a day that ends early is refused", () => {
  const usual = weekOf(null)
  assert.equal(weekError(usual), "")
  assert.match(weekError({ ...usual, days: [] }), /at least one/)
  assert.match(weekError({ ...usual, limited: true, from: "18:00", to: "09:00" }), /end after/)
  assert.equal(weekFrom(1).join(), "mon,tue,wed,thu,fri,sat,sun")
})

test("the address of one domain gives those of the others", () => {
  assert.equal(addressOf("/calendar/a.ics?key=k%2B1", "front desk", "http://127.0.0.1:4100"), "http://127.0.0.1:4100/calendar/front%20desk.ics?key=k%2B1")
})
