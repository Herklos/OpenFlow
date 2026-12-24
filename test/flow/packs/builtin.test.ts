import assert from "node:assert/strict"
import { join } from "node:path"
import { describe, test } from "node:test"
import { builtinNames } from "../../../src/flow/packs/source.ts"
import { project } from "./helpers.ts"

const names = builtinNames(join(import.meta.dirname, "../../../templates/packs"))

describe("the built-in packs", () => {
  test("every one installs in an empty project, validates with no warning and passes its flow tests", (t) => {
    assert.ok(names.includes("finance") && names.includes("support"), names.join())
    const p = project(t)
    const [first, ...rest] = names
    const start = p.cli("init", "--pack", first!, "--provider", "mock")
    assert.equal(start.code, 0, start.err)
    for (const name of rest) {
      const added = p.cli("add", name, "--yes")
      assert.equal(added.code, 0, added.out + added.err)
      assert.doesNotMatch(added.out, /MISSING/)
    }
    assert.equal(p.has(".flows/flows/build-task.yaml"), false, "init --pack leaves the software templates out")
    const valid = p.cli("validate")
    assert.equal(valid.code, 0, valid.out)
    assert.doesNotMatch(valid.out + valid.err, /warning|error/)
    const tested = p.cli("test", "--json")
    const report = JSON.parse(tested.out)
    assert.equal(tested.code, 0, tested.out)
    for (const result of report.flows) assert.deepEqual([result.flow, result.coverage.nodes], [result.flow, []])
    const flows = p.cli("list").out.split("\n").filter((line) => /^\S/.test(line)).map((line) => line.split(" ")[0])
    assert.deepEqual(report.flows.map((r: { flow: string }) => r.flow).sort(), flows.sort(), "each flow has a test")
  })

  test("they sit beside the software templates, and a mock run reaches its question", (t) => {
    const p = project(t)
    assert.equal(p.cli("init", "--provider", "mock").code, 0)
    for (const name of names) assert.equal(p.cli("add", name, "--yes").code, 0)
    assert.equal(p.cli("validate").code, 0)
    p.write("inbox/invoices/a.txt", "an invoice")
    for (const args of [["invoice-intake", "path=inbox/invoices/a.txt"], ["ticket-triage", "message=help"]]) {
      const run = p.cli("run", ...args)
      assert.equal(run.code, 3, run.out + run.err)
    }
    assert.equal(p.cli("run", "monthly-summary").code, 0)
  })
})
