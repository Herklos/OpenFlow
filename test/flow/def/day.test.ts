import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate } from "../../../src/flow/def/index.ts"

const run = (text: string, d: string | null = "2026-11-30") => evaluate(text, { d })

test("day() writes a date for people, in English or in the language asked for", () => {
  assert.equal(run("day(d)"), "30 November 2026")
  assert.equal(run("day(d, 'fr')"), "30 novembre 2026")
  assert.equal(run("day(d)", "2026-03-05T09:30"), "5 March 2026")
  assert.equal(run("or(day(d), 'no date')", null), "no date")
  assert.throws(() => run("day(d)", "soon"), /cannot read "soon" as a date/)
  assert.throws(() => run("day(d, 'no such')"), /knows no language/)
})
