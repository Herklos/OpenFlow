import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { test } from "node:test"
import { chainOf, createRunIndex } from "../../../src/flow/web/runs.ts"
import { finished } from "../run/helpers.ts"
import { call, project, serve } from "./helpers.ts"

const INNER = `version: 1\ntitle: Inner\nnodes:\n  a: { type: agent, provider: fake, prompt: go }\n`
const OUTER = `version: 1\ntitle: Outer\nnodes:\n  own: { type: agent, provider: fake, prompt: go }\n  sub: { type: flow, flow: inner }\nedges: [ own -> sub ]\n`

/**
 * first calls a run; `early` was set off by that called run and `next` by the first, `last` by next.
 *   first ($0.50 + $0.50) -> early ($0.50), next ($1.00) -> last ($0.50)
 */
async function chain() {
  const p = project({ inner: INNER, outer: OUTER })
  const run = p.fake.run.bind(p.fake)
  p.fake.run = async (...args) => ({ ...(await run(...args)), usage: { cost_usd: 0.5 } })
  const engine = await p.engine()
  const go = async (flow: string, cause?: { run: string; depth: number }) => {
    const result = await engine.apply({ type: "start", flow, inputs: {}, ...(cause ? { trigger: "flow", cause } : {}) } as never)
    assert.ok(result.ok, JSON.stringify(result))
    await finished(engine, result.run!)
    return result.run!
  }
  const first = await go("outer")
  const inner = engine.list().find((one) => one.parent?.run === first)!.id
  const early = await go("inner", { run: inner, depth: 1 })
  const next = await go("outer", { run: first, depth: 1 })
  const last = await go("inner", { run: next, depth: 2 })
  return { ...p, first, inner, early, next, last }
}

test("the run that started it all has the cost of every run it set off, each counted once", async () => {
  const p = await chain()
  const runs = createRunIndex(p.root).list()
  const of = (id: string) => runs.find((run) => run.id === id)!
  assert.equal(of(p.first).usage_total.cost_usd, 1, "its own total stays what it was")
  assert.deepEqual(of(p.first).chain, { runs: 3, usage: { cost_usd: 3 } })
  assert.deepEqual(of(p.next).chain, { runs: 1, usage: { cost_usd: 1.5 } })
  assert.deepEqual(of(p.inner).chain, { runs: 1, usage: { cost_usd: 1 } })
  assert.equal(of(p.last).chain, undefined)
  assert.deepEqual([of(p.first).after, of(p.next).after, of(p.last).after], [undefined, p.first, p.next])

  const web = await serve(p.root)
  const page = (await call(web, `/api/flow/runs/${p.first}`)).json
  assert.equal(page.chain.count, 2, "straight after it, or after a run it called")
  assert.deepEqual(new Set(page.chain.next.map((one: { id: string }) => one.id)), new Set([p.early, p.next]))
  const later = page.chain.next.find((one: { id: string }) => one.id === p.next)
  assert.deepEqual([later.runs, later.usage.cost_usd, later.flow_title], [1, 1.5, "Outer"])
  assert.equal((await call(web, `/api/flow/runs/${p.last}`)).json.chain, undefined)

  const cli = (...args: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, "../../../src/flow/cli/main.ts"), "status", ...args], { cwd: p.root, encoding: "utf8" })
  assert.match(cli(p.first), /set off 3 more runs, with this one .*\$3/)
  assert.match(cli(p.last), new RegExp(`set off by ${p.next}`))
  assert.equal(JSON.parse(cli(p.first, "--json")).chain.runs, 3)
})

test("runs that name each other, which no host writes, do not go round for ever", async () => {
  const p = project({ inner: INNER })
  const engine = await p.engine()
  const [one, two] = ["r-20260101-000000-aaaaaaaa", "r-20260101-000000-bbbbbbbb"]
  for (const [run, cause] of [[one, two], [two, one]]) {
    assert.ok((await engine.apply({ type: "start", flow: "inner", inputs: {}, run, trigger: "flow", cause: { run: cause, depth: 1 } } as never)).ok)
    await finished(engine, run!)
  }
  const runs = createRunIndex(p.root).list()
  assert.equal(runs.length, 2)
  for (const run of runs) assert.ok(run.chain!.runs >= 1 && chainOf(runs, run).count === 1)
})
