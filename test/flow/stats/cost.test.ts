// What a run of a flow has cost before, and where that is said.
import assert from "node:assert/strict"
import { test } from "node:test"
import { costText, flowCosts, type CostRun } from "../../../src/flow/stats/cost.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { CONFIG, project } from "../cli/helpers.ts"

const NOW = Date.parse("2026-03-31T00:00:00Z")
let n = 0
const run = (flow: string, cost: number, more: Partial<CostRun> = {}): CostRun =>
  ({ id: `r${n++}`, flow, status: "succeeded", ended_at: "2026-03-30T00:00:00Z", usage: { cost_usd: cost }, ...more })

test("the middle and the high end of the runs that succeeded in the last 30 days, subflows included", () => {
  const parent = run("f", 1, { id: "p" })
  const runs = [
    parent, run("child", 2, { parent: { run: "p" }, status: "failed" }), run("f", 1), run("f", 5),
    run("f", 100, { status: "failed" }), run("f", 100, { status: "cancelled" }), run("f", 100, { ended_at: "2026-02-01T00:00:00Z" }), run("f", 100, { status: "waiting", ended_at: undefined }),
  ]
  assert.deepEqual(flowCosts(runs, NOW).get("f"), { runs: 3, median_usd: 3, high_usd: 5 })
  assert.equal(flowCosts(runs, NOW).has("child"), false)
})

test("nothing under three runs, and nothing when none cost anything", () => {
  assert.equal(flowCosts([run("f", 1), run("f", 1)], NOW).size, 0)
  assert.equal(flowCosts([run("f", 0), run("f", 0), run("f", 0)], NOW).size, 0)
})

test("in words", () => {
  assert.equal(costText({ runs: 18, median_usd: 0.05, high_usd: 0.12 }), "about $0.05 a run, up to $0.12 (18 runs)")
  assert.equal(costText({ runs: 3, median_usd: 2, high_usd: 2 }), "about $2.00 a run (3 runs)")
  assert.equal(costText({ runs: 3, median_usd: 0.002, high_usd: 0.5 }), "under $0.01 a run, up to $0.50 (3 runs)")
})

test("list, show, run and the page say it", async (t) => {
  const p = project(t, { paid: "version: 1\nnodes: { a: { type: agent, prompt: hi } }\n", set: "version: 1\nnodes: { a: { type: set, values: { x: 1 } } }\n" })
  p.write(".flows/config.yaml", CONFIG.replace("script: mock.json", "script: mock.json, cost_usd: 0.05"))
  p.write(".flows/kinds/item.yaml", "version: 1\nprefix: ITM\nfields: {}\nstatuses: [{ id: open }]\n")
  p.write(".flows/flows/take.yaml", "version: 1\ninputs: { item: { type: string, kind: item } }\nnodes: { a: { type: agent, prompt: hi } }\n")
  const ok = (args: string[]) => { const r = p.cli(args); assert.equal(r.code, 0, r.out + r.err); return r }
  ok(["record", "new", "item", "title=One"])
  for (let i = 0; i < 2; i++) ok(["run", "paid"])
  assert.doesNotMatch(ok(["list"]).out, /a run/)
  assert.doesNotMatch(ok(["run", "paid"]).err, /costs/)
  for (let i = 0; i < 3; i++) ok(["run", "take", "item=ITM-1"])
  for (let i = 0; i < 3; i++) ok(["run", "set"])
  const said = "about $0.05 a run (3 runs)"
  assert.ok(ok(["run", "paid"]).err.includes(`paid costs ${said}`))
  const list = ok(["list"]).out
  assert.match(list, /last: \S+ succeeded, \S+ ago {2}about \$0\.05 a run \(4 runs\)/)
  assert.doesNotMatch(list, /\$0\.00/)
  assert.match(ok(["show", "take"]).out, /^cost: about \$0\.05 a run \(3 runs\)$/m)
  assert.doesNotMatch(ok(["show", "set"]).out, /cost:/)

  const web = await startFlowWeb({ root: p.root })
  t.after(() => web.close())
  const get = async (path: string) => (await fetch(`http://127.0.0.1:${web.port}${path}`, { headers: { authorization: `Bearer ${web.token}` } })).json() as Promise<any>
  const flows = (await get("/api/flow/flows")).flows
  assert.deepEqual(flows.find((f: any) => f.name === "take").cost, { runs: 3, median_usd: 0.05, high_usd: 0.05 })
  assert.equal(flows.find((f: any) => f.name === "set").cost, undefined)
  assert.deepEqual((await get("/api/flow/kinds/item/flows?ids=ITM-1")).flows[0].cost, { runs: 3, median_usd: 0.05, high_usd: 0.05 })
  assert.equal((await get("/api/flow/records/ITM-1")).flows[0].cost.runs, 3)
})
