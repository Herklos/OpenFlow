import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { MAIN } from "../cli/helpers.ts"
import { call, serve } from "../web/helpers.ts"
import { project } from "./helpers.ts"

function setup(t: Parameters<typeof project>[0]) {
  const p = project(t)
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: p.root, encoding: "utf8", timeout: 60_000 })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { ...p, cli }
}

test("nothing is asked before the plan is accepted", (t) => {
  const p = setup(t)
  const results = () => (existsSync(join(p.root, ".flows/evals/results")) ? readdirSync(join(p.root, ".flows/evals/results")) : [])
  const dry = p.cli("eval", "triage", "--dry-run")
  assert.equal(dry.code, 0, dry.err)
  assert.match(dry.out, /2 cases x 2 models x 1 prompt x 1 repeat\n[\s\S]*4 calls, estimate \$0\.00/)
  const asked = p.cli("eval", "triage")
  assert.equal(asked.code, 1)
  assert.match(asked.err, /nothing was asked of a model.*--yes/)
  assert.deepEqual(results(), [])
  const done = p.cli("eval", "triage", "--yes")
  // The mock answers the first value of the enum.
  assert.match(done.out, /acme\/small +current +1 of 2 +1\/2/, done.err)
  assert.equal(done.code, 1)
  assert.equal(results().length, 1)
  assert.equal(JSON.parse(p.cli("eval", "triage", "--yes", "--json").out).result.calls, 4)
  assert.match(p.cli("eval", "compare", "triage").out, /money +acme\/small +current +1 of 1 +1 of 1/)
  assert.match(p.cli("eval").out, /triage +triage \/ sort +2 cases +last .*: 2 of 4 passed/)
})

test("eval add keeps what the person corrected, and warns about git", (t) => {
  const p = setup(t)
  assert.equal(p.cli("run", "triage", "message=Broken since today").code, 3)
  assert.equal(p.cli("decide", "last", "ok", "--field", "category=bug").code, 0)
  const added = p.cli("eval", "add", "last", "sort")
  assert.equal(added.code, 0, added.err)
  assert.match(added.out, /corrected: category[\s\S]*goes into git/)
  const file = readFileSync(join(p.root, ".flows/evals/triage-sort.yaml"), "utf8")
  assert.match(file, /message: Broken since today[\s\S]*output\.category == "bug"[\s\S]*expected:\n +category: bug/)
  assert.match(p.cli("eval", "add", "last", "sort").out, /added to .*\(2\)/)
  assert.match(p.cli("eval", "add", "last", "fix").err, /not an agent node/)
  assert.equal(p.cli("eval", "triage-sort", "--dry-run").code, 0)
})

test("a mistake in the file is placed", (t) => {
  const p = setup(t)
  p.write(".flows/evals/bad.yaml", "version: 1\nflow: triage\nnode: fix\ncases:\n  - inputs: { message: a }\n    checks: [\"result == 1\"]\n")
  const out = p.cli("eval", "bad", "--dry-run")
  assert.match(out.err, /bad\.yaml:3:\d+: node: must name an agent node/)
  assert.match(out.err, /"result" is not known in a check/)
})

test("the page reads evaluations and their results", async (t) => {
  const p = setup(t)
  p.cli("eval", "triage", "--yes")
  const web = await serve(p.root, false)
  const list = await call(web, "/api/flow/evals")
  assert.deepEqual(list.json.evals.map((e: any) => [e.name, e.cases, e.results]), [["triage", 2, 1]])
  const one = await call(web, "/api/flow/evals/triage")
  assert.equal(one.json.results[0].summary.cells.length, 2)
  assert.equal((await call(web, "/api/flow/evals/none")).status, 404)
})
