// How long a run of a flow usually takes, and where that is said.
import assert from "node:assert/strict"
import { test } from "node:test"
import type { CostRun } from "../../../src/flow/stats/cost.ts"
import type { RunFacts } from "../../../src/flow/stats/digest.ts"
import { durationsOf, durationText } from "../../../src/flow/stats/duration.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { durationSentence, durationText as short } from "../../../apps/openflow/src/data/cost.ts"
import { CONFIG, project } from "../cli/helpers.ts"

const NOW = Date.parse("2026-03-31T00:00:00Z")

test("waiting for people is left out, once when two questions are open, those of subflows included", () => {
  const runs: CostRun[] = []
  const facts = new Map<string, RunFacts>()
  const add = (id: string, seconds: number, waits: [number, number][], more: Partial<CostRun> = {}) => {
    runs.push({ id, flow: "f", status: "succeeded", ended_at: "2026-03-30T00:00:00Z", usage: {}, ...more })
    facts.set(id, { id, flow: "f", status: "succeeded", created: 0, ended: seconds * 1000, duration: seconds * 1000, visits: {}, attempts: [], loops: 0,
      waits: waits.map(([from, to]) => ({ node: "n", from: from * 1000, to: to * 1000 })) })
  }
  add("a", 100, [[10, 50], [20, 40], [45, 60]]) // 100 - 50
  add("b", 100, [])
  add("c", 100, [[0, 10]]) // with its child's 10..30: 70
  add("kid", 30, [[10, 30]], { flow: "k", parent: { run: "c" }, status: "failed" })
  add("old", 9, [], { ended_at: "2026-02-01T00:00:00Z" })
  add("bad", 9, [], { status: "failed" })
  const asked: string[] = []
  const found = durationsOf(runs, (id) => (asked.push(id), facts.get(id)), NOW)
  assert.deepEqual(found.get("f"), { runs: 3, median_ms: 70_000, high_ms: 100_000 })
  assert.equal(found.has("k"), false)
  assert.deepEqual(asked.sort(), ["a", "b", "c", "kid"], "no other journal is read")
  assert.equal(durationsOf(runs.slice(0, 2), (id) => facts.get(id), NOW).size, 0, "under three runs")
})

test("in words", () => {
  assert.equal(durationText({ runs: 18, median_ms: 250_000, high_ms: 542_000 }), "takes about 4m 10s, up to 9m 2s (18 runs)")
  assert.equal(durationText({ runs: 3, median_ms: 20, high_ms: 40 }), "takes under 1s (3 runs)")
  assert.equal(short({ runs: 3, median_ms: 250_000, high_ms: 250_000 }), "Usually takes 4m 10s")
  assert.match(durationSentence({ runs: 3, median_ms: 60_000, high_ms: 120_000 }), /about 1m, and nine of ten under 2m, not counting .* from 3 runs/)
})

test("list, show, run and the page say it", async (t) => {
  const p = project(t, { set: "version: 1\nnodes: { a: { type: set, values: { x: 1 } } }\n" })
  p.write(".flows/config.yaml", CONFIG)
  p.write(".flows/kinds/item.yaml", "version: 1\nprefix: ITM\nfields: {}\nstatuses: [{ id: open }]\n")
  p.write(".flows/flows/take.yaml", "version: 1\ninputs: { item: { type: string, kind: item } }\nnodes: { a: { type: set, values: { x: 1 } } }\n")
  const ok = (args: string[]) => { const r = p.cli(args); assert.equal(r.code, 0, r.out + r.err); return r }
  ok(["record", "new", "item", "title=One"])
  for (let i = 0; i < 2; i++) ok(["run", "set"])
  assert.doesNotMatch(ok(["list"]).out, /takes/)
  for (let i = 0; i < 3; i++) ok(["run", "take", "item=ITM-1"])
  ok(["run", "set"])
  assert.match(ok(["run", "set"]).err, /set takes .*\(3 runs\), without waiting for people/)
  assert.match(ok(["list"]).out, /last: .* takes .*\(4 runs\)/)
  assert.match(ok(["show", "take"]).out, /^time: takes .*\(3 runs\), without waiting for people$/m)
  assert.equal(JSON.parse(ok(["show", "take", "--json"]).out).duration.runs, 3)

  const web = await startFlowWeb({ root: p.root })
  t.after(() => web.close())
  const get = async (path: string) => (await fetch(`http://127.0.0.1:${web.port}${path}`, { headers: { authorization: `Bearer ${web.token}` } })).json() as Promise<any>
  assert.equal((await get("/api/flow/flows")).flows.find((f: any) => f.name === "take").duration.runs, 3)
  assert.equal((await get("/api/flow/kinds/item/flows?ids=ITM-1")).flows[0].duration.runs, 3)
})
