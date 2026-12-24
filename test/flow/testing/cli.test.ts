import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"

const ROOT = join(import.meta.dirname, "../../..")

function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "openflow-testcli-"))
  after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  const openflow = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "src/flow/cli/main.ts"), ...args], { cwd: dir, encoding: "utf8", timeout: 120_000 })
  return { dir, openflow }
}

describe("openflow test, from the command line", () => {
  test("the templates come with tests that pass and cover their loops and decisions", () => {
    const { dir, openflow } = fresh()
    assert.equal(openflow("init").status, 0)
    const run = openflow("test", "--json")
    const report = JSON.parse(run.stdout)
    assert.equal(run.status, 0, run.stdout)
    const flows = report.flows.map((f: { flow: string }) => f.flow)
    for (const flow of ["build-task", "decision-record", "spec-change", "release", "deploy", "incident-triage", "spike", "hello"]) assert.ok(flows.includes(flow), flow)
    for (const f of report.flows) assert.deepEqual([f.flow, f.coverage.nodes, f.coverage.edges], [f.flow, [], []])
    assert.equal(existsSync(join(dir, ".flows/runs")), false)
  })

  test("init --template copies the test of the flow; a broken flow is explained", () => {
    const { dir, openflow } = fresh()
    openflow("init", "--template", "hello")
    assert.deepEqual(readdirSync(join(dir, ".flows/tests")), ["hello.yaml"])
    const flow = join(dir, ".flows/flows/hello.yaml")
    writeFileSync(flow, readFileSync(flow, "utf8").replace("output.choice == 'no'", "output.choice == 'nope'"))
    const run = openflow("test", "hello")
    assert.equal(run.status, 1)
    assert.match(run.stdout, /FAIL {2}no stays/)
    assert.match(run.stdout, /path: greeting -> print -> ask/)
    assert.match(run.stdout, /outputs\.said: expected Staying/)
    assert.match(openflow("test", "nothing").stderr, /openflow test --init nothing/)
    assert.equal(openflow("test", "--init", "hello").status, 1)
  })
})
