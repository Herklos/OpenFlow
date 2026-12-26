import { test } from "node:test"
import assert from "node:assert/strict"
import { asCsv, asTabs, cellOf, fileName } from "../../../apps/openflow/src/data/sheet.ts"

test("a cell that looks like a formula is text, and a number stays a number", () => {
  assert.equal(asCsv([["=1+1", "@a", -3, "-3", 'say "a, b"']]), `'=1+1,'@a,-3,'-3,"say ""a, b"""\r\n`)
  assert.equal(asTabs([["a\tb\nc", null], ["+x", 1.5]]), "a b c\t\n'+x\t1.5")
})

test("any value of a result is one cell", () => {
  assert.deepEqual([null, undefined, true, "x", 2, ["a", 1, null], [{ a: 1 }], { b: [2] }].map((v) => cellOf(v as never)), [null, null, "Yes", "x", 2, "a, 1, ", '[{"a":1}]', '{"b":[2]}'])
})

test("a file is named by the words of the title", () => {
  assert.equal(fileName("Coûts & marges / 2026"), "coûts-marges-2026.csv")
  assert.equal(fileName("../.."), "table.csv")
})
