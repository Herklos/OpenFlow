import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { csvLine, guard, parseCsv, unguard } from "../../../src/flow/files/csv.ts"
import { convert, readTable } from "../../../src/flow/files/table.ts"

describe("csv", () => {
  test("quotes, line breaks, separators, a byte order mark and empty cells survive a round trip", () => {
    const rows = [["a", "b", "c"], ['say "hi"', "two\nlines", ""], ["x;y", "tab\there", " padded "], ["", "", ""]]
    for (const delimiter of [",", ";", "\t"]) {
      const text = `\ufeff${rows.map((row) => csvLine(row, delimiter)).join("\r\n")}\r\n`
      assert.deepEqual(parseCsv(text), { rows, delimiter })
    }
    assert.deepEqual(parseCsv(`${csvLine([""], ",")}\n`).rows, [[""]])
    assert.throws(() => parseCsv('a,b\n1,"two'), /row 2: a quote is opened and never closed/)
  })

  test("cells that would run as formulas are guarded and come back as they were", () => {
    for (const text of ["=1+1", "+x", "-x", "@cmd", "'=1", "-5", "+31", "plain", "'quoted'"]) assert.equal(unguard(guard(text)), text)
    assert.equal(csvLine(["=SUM(A1)", "-12.50", -3], ","), "'=SUM(A1),-12.50,-3")
  })

  test("a table names the row that does not fit", () => {
    assert.throws(() => readTable("a,b\n1,2\n1,2,3\n"), /row 3 has 3 cells and there are 2 columns/)
    assert.throws(() => readTable("a,a\n"), /named twice/)
    assert.deepEqual(readTable("a;b;\n1;2;\n").columns, ["a", "b"])
  })

  test("cells by type", () => {
    assert.deepEqual(convert("number", "1.234,50", ";"), { value: 1234.5 })
    assert.deepEqual(convert("number", "", ";"), { value: null })
    assert.ok("problem" in convert("number", "1,234.50", ","))
    assert.ok("problem" in convert("date", "31.03.2026"))
    assert.ok("problem" in convert("date", "2026-02-30"))
    assert.deepEqual(convert("boolean", "Yes"), { value: true })
  })
})

test("a {a,b} glob that holds folders matches all it names", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { dirname, join } = await import("node:path")
  const { findFiles } = await import("../../../src/flow/run/artifacts/glob.ts")
  const root = mkdtempSync(join(tmpdir(), "openflow-glob-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of ["a/x.md", "b/c/x.md", "d/e/f/x.md", "node_modules/m/x.md"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), "")
  }
  const found = (glob: string) => findFiles(root, glob).files
  assert.deepEqual(found("{a,b/c}/*.md"), ["a/x.md", "b/c/x.md"])
  assert.deepEqual(found("{a,d/**}/x.md"), ["a/x.md", "d/e/f/x.md"])
  assert.deepEqual(found("{a,node_modules/m}/x.md"), ["a/x.md", "node_modules/m/x.md"])
})
