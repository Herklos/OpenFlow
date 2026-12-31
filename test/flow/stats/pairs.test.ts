// The period before, and each figure against it with the one that guards it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { computeStats, DAY_MS } from "../../../src/flow/stats/compute.ts"
import type { RunFacts } from "../../../src/flow/stats/digest.ts"
import { pairsOf } from "../../../src/flow/stats/pairs.ts"
import type { StatsPeriod } from "../../../src/flow/web/contract.ts"
import { pairText } from "../../../apps/openflow/src/views/model/screens.ts"
import { loadConfig, loadDomains, loadFlows } from "../../../src/flow/def/index.ts"
import { resolveScreen, screenData } from "../../../src/flow/screens/index.ts"
import type { ScreenPayload } from "../../../src/flow/web/contract.ts"
import { createRunIndex } from "../../../src/flow/web/runs.ts"
import { project } from "../cli/helpers.ts"

const period = (more: Partial<StatsPeriod> = {}): StatsPeriod =>
  ({ runs: 10, succeeded: 8, success_rate: 0.8, first_pass_rate: 0.8, median_ms: 60_000, waiting_ms: 0, cost_usd: 8, loop_rounds: 0, ...more })
const verdicts = (now: Partial<StatsPeriod>, before: Partial<StatsPeriod> = {}) =>
  Object.fromEntries(pairsOf(period(now), period(before)).map((p) => [p.figure, p.verdict]))

test("a gain is one only when its guard holds", () => {
  assert.deepEqual(verdicts({}), { median_ms: "same", cost_per_success_usd: "same", runs: "same" })
  assert.deepEqual(verdicts({ median_ms: 30_000, cost_usd: 4, runs: 20, succeeded: 8 }), { median_ms: "better", cost_per_success_usd: "better", runs: "better" })
  assert.deepEqual(verdicts({ median_ms: 30_000, cost_usd: 4, runs: 20, first_pass_rate: 0.5, success_rate: 0.5 }), { median_ms: "not a gain yet", cost_per_success_usd: "not a gain yet", runs: "not a gain yet" })
  assert.deepEqual(verdicts({ median_ms: 90_000, cost_usd: 16, runs: 6 }), { median_ms: "worse", cost_per_success_usd: "worse", runs: "worse" })
  // The same figure with a guard that fell is not the same.
  assert.equal(verdicts({ first_pass_rate: 0.5 }).median_ms, "worse")
  // Under 2 points the guard holds, from 2 points on it does not.
  assert.equal(verdicts({ median_ms: 30_000, first_pass_rate: 0.79 }).median_ms, "better")
  assert.equal(verdicts({ median_ms: 30_000, first_pass_rate: 0.78 }).median_ms, "not a gain yet")
})

test("a flow that fails sooner is not faster: the time is then guarded by the runs that succeed", () => {
  const [time] = pairsOf(period({ median_ms: 1000, success_rate: 0.1, first_pass_rate: 1 }), period({ success_rate: 1 }))
  assert.deepEqual([time!.guard, time!.verdict], ["success_rate", "not a gain yet"])
  assert.equal(pairText(time!).guard, "Success rate 10%, was 100%")
})

test("nothing is said of few runs, of a figure or a guard that is not there, or of no cost", () => {
  assert.deepEqual(pairsOf(period({ runs: 4 }), period()), [])
  assert.deepEqual(pairsOf(period(), period({ runs: 4 })), [])
  assert.deepEqual(verdicts({ first_pass_rate: null, succeeded: 0 }), { runs: "same" })
  assert.deepEqual(Object.keys(verdicts({ cost_usd: 0 }, { cost_usd: 0 })), ["median_ms", "runs"])
})

test("in words on the page", () => {
  const [time] = pairsOf(period({ median_ms: 30_000, first_pass_rate: 0.5 }), period())
  assert.deepEqual(pairText(time!), { name: "Median duration", value: "30s, was 1m", guard: "First pass 50%, was 80%", verdict: "Not a gain yet" })
})

test("the period before is the same length, and a flow without runs then has none", () => {
  const now = Date.parse("2026-03-31T00:00:00Z")
  let n = 0
  const run = (flow: string, daysAgo: number, more: Partial<RunFacts> = {}): RunFacts =>
    ({ id: `r${n++}`, flow, status: "succeeded", created: now - daysAgo * DAY_MS, duration: 1000, visits: {}, attempts: [], waits: [], loops: 0, ...more })
  const before = Array.from({ length: 5 }, () => run("f", 10, { duration: 4000 }))
  const all = [...before, ...Array.from({ length: 5 }, () => run("f", 2)), run("g", 2), run("f", 15), run("h", 10, { status: "failed" })]
  const found = computeStats(all, { days: 7, now })
  assert.deepEqual(found.total.previous, { runs: 6, succeeded: 5, success_rate: 5 / 6, first_pass_rate: null, median_ms: 4000, waiting_ms: 0, cost_usd: 0, loop_rounds: 0 })
  const [f, g] = found.flows
  assert.deepEqual([f!.previous!.runs, f!.previous!.median_ms], [5, 4000])
  assert.deepEqual(f!.pairs!.map((p) => [p.figure, p.now, p.before, p.verdict]), [["runs", 5, 5, "same"]])
  assert.equal("previous" in g!, false)
  assert.equal("previous" in computeStats(all, { days: 30, now }).total, false)
})

test("the metrics screen pairs its days with the days before, and says nothing of few runs", (t) => {
  const p = project(t, { set: "version: 1\nnodes: { a: { type: set, values: { x: 1 } } }\n" })
  for (let i = 0; i < 10; i++) assert.equal(p.cli(["run", "set"]).code, 0)
  const flows = loadFlows(p.root, loadConfig(p.root).config)
  // The first five ran, as far as the screen knows, three days ago.
  const runs = createRunIndex(p.root).list()
  const now = Date.now()
  const shown = (older: number) => {
    const moved = runs.map((run, i) => (i < older ? { ...run, created_at: new Date(now - 3 * DAY_MS).toISOString() } : run))
    const data = screenData({ root: p.root, config: loadConfig(p.root).config, flows, domains: loadDomains(p.root, flows), runs: moved, now })
    return resolveScreen(data, { kind: "flow", name: "set" }, { id: "m", type: "metrics", days: 2 }, ["set"]) as Extract<ScreenPayload, { type: "metrics" }>
  }
  const found = shown(5)
  assert.equal(found.total, 5)
  assert.deepEqual(found.pairs!.find((pair) => pair.figure === "runs"), { figure: "runs", now: 5, before: 5, guard: "success_rate", guard_now: 1, guard_before: 1, verdict: "same" })
  assert.deepEqual(found.by_flow[0]!.pairs, found.pairs)
  assert.equal("pairs" in shown(4), false)
})
