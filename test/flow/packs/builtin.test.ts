import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { builtinNames } from "../../../src/flow/packs/source.ts"
import { project } from "./helpers.ts"

const names = builtinNames(join(import.meta.dirname, "../../../templates/packs"))

/** Packs that call flows of the software templates. A manifest cannot say so, so the project gets those flows first. */
const CALLS: Record<string, string[]> = { development: ["build-task", "release"] }

describe("the built-in packs", { concurrency: availableParallelism() }, () => {
  test("the ones for other fields are there", () => assert.ok(names.includes("finance") && names.includes("support"), names.join()))

  for (const name of names) {
    test(`${name} installs in an empty project, validates with no warning and passes its flow tests`, async (t) => {
      const p = project(t)
      const calls = name in CALLS
      for (const template of CALLS[name] ?? []) assert.equal((await p.start("init", "--template", template, "--provider", "mock")).code, 0)
      const start = calls ? await p.start("add", name, "--yes") : await p.start("init", "--pack", name, "--provider", "mock")
      assert.equal(start.code, 0, start.out + start.err)
      assert.doesNotMatch(start.out, /MISSING/)
      assert.equal(p.has(".flows/flows/build-task.yaml"), calls, "init --pack leaves the software templates out")
      const valid = await p.start("validate")
      assert.equal(valid.code, 0, valid.out)
      assert.doesNotMatch(valid.out + valid.err, /warning|error/)
      for (const file of readdirSync(join(p.dir, ".flows/domains"))) {
        assert.match(readFileSync(join(p.dir, ".flows/domains", file), "utf8"), /^screens:\n {2}- \{ id: \w+, type: dashboard,/m, `${file} opens on its dashboard`)
      }
      const tested = await p.start("test", "--json")
      assert.equal(tested.code, 0, tested.out + tested.err)
      const report = JSON.parse(tested.out)
      for (const result of report.flows) assert.deepEqual([result.flow, result.coverage.nodes], [result.flow, []])
      const flows = readdirSync(join(p.dir, ".flows/flows")).map((file) => file.replace(/\.yaml$/, ""))
      assert.deepEqual(report.flows.map((r: { flow: string }) => r.flow).sort(), flows.sort(), "each flow has a test")
    })
  }

  // Not `p.cli`: that holds the event loop for as long as it takes to add every pack, and the tests beside this one run out of time.
  test("they sit beside the software templates, and a mock run reaches its question", async (t) => {
    const p = project(t)
    assert.equal((await p.start("init", "--provider", "mock")).code, 0)
    // A pack that another builds on goes first: adding the other installs it, and it can not be added twice.
    const needed = names.flatMap((n) => readFileSync(join(import.meta.dirname, "../../../templates/packs", n, "pack.yaml"), "utf8").match(/^needs_packs: \[(.*)\]/m)?.[1]!.split(", ") ?? [])
    for (const name of new Set([...needed, ...names])) {
      const added = await p.start("add", name, "--yes")
      assert.equal(added.code, 0, added.out + added.err)
    }
    const valid = await p.start("validate")
    assert.equal(valid.code, 0, valid.out)
    p.write("inbox/invoices/a.txt", "an invoice")
    for (const args of [["invoice-intake", "path=inbox/invoices/a.txt"], ["ticket-triage", "message=help"]]) {
      const run = await p.start("run", ...args)
      assert.equal(run.code, 3, run.out + run.err)
    }
    assert.equal((await p.start("run", "monthly-summary")).code, 0)
  })
})
