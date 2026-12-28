import assert from "node:assert/strict"
import { test } from "node:test"
import { computeStats, percentile } from "../../../src/flow/stats/compute.ts"
import { digest } from "../../../src/flow/stats/digest.ts"
import { projectStats } from "../../../src/flow/stats/index.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import type { FlowDef, FlowEvent } from "../../../src/flow/types.ts"
import { project as cliProject } from "../cli/helpers.ts"

const T0 = Date.parse("2026-03-01T00:00:00.000Z")

/** Events at whole seconds after T0; only what the fold reads. */
function journal(def: Partial<FlowDef>, extra: object, steps: [number, string, object][]): FlowEvent[] {
  const full = { flow: "f", def: { nodes: [], edges: [], ...def }, inputs: {}, ...extra }
  return ([[0, "run_created", full], ...steps] as [number, string, Record<string, unknown>][])
    .map(([s, type, data], i) => ({ seq: i + 1, ts: new Date(T0 + s * 1000).toISOString(), type, data, prev: "", hash: "" }))
}

const node = (id: string, type: string, more: object = {}) => ({ id, type, independent_of: [], ...more }) as unknown as FlowDef["nodes"][number]
const def: Partial<FlowDef> = {
  nodes: [node("build", "agent"), node("review", "agent", { independent_of: ["build"] }), node("ask", "human"), node("sub", "flow")],
  edges: [{ id: "review->build", from: "review", to: "build", on: "success", loop: { max: 3 } }],
}

/** build, review rejects once, a person answers after `wait` seconds. */
function reviewed(id: string, reject: boolean, wait: number, status = "succeeded") {
  const steps: [number, string, object][] = [[1, "run_started", {}]]
  const agent = (n: string, visit: number, from: number, model: string, cost: number) => steps.push(
    [from, "node_started", { node: n, visit }],
    [from, "attempt_started", { node: n, visit, attempt: 1, model }],
    [from + 10, "attempt_finished", { node: n, visit, attempt: 1, status: "succeeded", usage: { cost_usd: cost, input_tokens: 100, output_tokens: 10 } }],
    [from + 10, "node_finished", { node: n, visit, status: "succeeded" }],
  )
  agent("build", 1, 1, "xai/a", 0.5)
  agent("review", 1, 11, "openai/b", 0.25)
  if (reject) {
    steps.push([21, "edges_resolved", { node: "review", edges: {}, loop: { edge: "review->build", reset: ["build", "review"] } }])
    agent("build", 2, 21, "xai/a", 0.5)
    agent("review", 2, 31, "openai/b", 0.25)
  }
  steps.push([41, "edges_resolved", { node: "review", edges: {} }])
  steps.push([41, "node_started", { node: "ask", visit: 1 }], [41, "attempt_started", { node: "ask", visit: 1, attempt: 1 }],
    [41, "node_waiting", { node: "ask", visit: 1, attempt: 1, request: { kind: "human", options: [], fields: {}, prompt: "", since: "" } }])
  if (wait) steps.push([41 + wait, "node_decided", { node: "ask", visit: 1, choice: "go" }], [41 + wait, "run_finished", { status }])
  return digest(journal(def, { id }, steps), id)!
}

test("nearest rank", () => {
  assert.equal(percentile([], 0.5), null)
  assert.equal(percentile([4, 1, 3, 2], 0.5), 2)
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9)
  assert.equal(percentile([7], 0.9), 7)
})

test("waiting, loops, first pass, usage and subflows", () => {
  const child = digest(journal({ nodes: [node("x", "agent")] }, { id: "c", flow: "kid", parent: { run: "a", node: "sub" } }, [
    [2, "run_started", {}], [2, "node_started", { node: "x", visit: 1 }], [2, "attempt_started", { node: "x", visit: 1, attempt: 1, model: "xai/a" }],
    [4, "attempt_finished", { node: "x", visit: 1, attempt: 1, status: "failed", usage: { cost_usd: 1 } }], [4, "run_finished", { status: "failed" }],
  ]), "c")!
  const all = [reviewed("a", true, 100), reviewed("b", false, 20, "failed"), reviewed("w", false, 0), child]
  const found = computeStats(all, { days: 30, now: T0 + 100_000 })
  assert.deepEqual(found.total, {
    runs: 3, succeeded: 1, failed: 1, cancelled: 0, active: 1, success_rate: 0.5, median_ms: 60_000, p90_ms: 140_000,
    waiting_ms: 100_000 + 20_000 + 59_000, cost_usd: 4, input_tokens: 800, output_tokens: 80,
    loop_rounds: 1, reviewed_runs: 3, first_pass_rate: 2 / 3,
  })
  assert.deepEqual(found.flows.map((f) => [f.flow, f.runs, f.cost_usd, f.first_pass_rate]), [["f", 3, 4, 2 / 3], ["kid", 1, 1, null]])
  const build = found.nodes.find((n) => n.node === "build")!
  assert.deepEqual([build.runs, build.visits, build.attempts, build.median_ms, build.cost_usd], [3, 4, 4, 10_000, 2])
  assert.equal(found.nodes.find((n) => n.node === "ask")!.waiting_ms, 179_000)
  assert.deepEqual(found.models.map((m) => [m.model, m.attempts, m.failed_attempts, m.cost_usd]), [["xai/a", 5, 1, 3], ["openai/b", 4, 0, 1]])

  const kid = computeStats(all, { days: 30, now: T0 + 100_000, flows: ["kid"] })
  assert.deepEqual([kid.total.runs, kid.total.cost_usd, kid.flows.length, kid.nodes.length], [1, 1, 1, 1])
  assert.equal(computeStats(all, { days: 1, now: T0 + 2 * 86_400_000 }).total.runs, 0)
})

test("openflow stats and GET /api/flow/stats read the same figures", async (t) => {
  const p = cliProject(t, { one: "version: 1\nnodes:\n  work: { type: agent, provider: mock, prompt: hi }\n" })
  assert.match(p.cli(["stats"]).out, /no runs in the last 30 days/)
  assert.equal(p.cli(["run", "one"]).code, 0)
  const text = p.cli(["stats"])
  assert.equal(text.code, 0, text.err)
  assert.match(text.out, /flow\s+runs\s+ok[\s\S]*one\s+1\s+1[\s\S]*total[\s\S]*nodes[\s\S]*work[\s\S]*models/)
  const json = JSON.parse(p.cli(["stats", "--json", "--days", "7", "--flow", "one"]).out)
  assert.equal(json.total.success_rate, 1)
  assert.equal(p.cli(["stats", "--days", "0"]).code, 1)

  const web = await startFlowWeb({ root: p.root })
  t.after(web.close)
  const get = (query: string) => fetch(`http://127.0.0.1:${web.port}/api/flow/stats${query}`, { headers: { authorization: `Bearer ${web.token}` } })
  const reply = await (await get("?days=7&flow=one")).json() as { total: object; since: string }
  assert.deepEqual(reply.total, projectStats(p.root, { days: 7, flows: ["one"] }).total)
  assert.equal((await get("?days=x")).status, 400)
})

test("what a stopped item of a for_each had spent counts for its step", () => {
  const at = (index: number) => ({ node: "each", visit: 1, attempt: 1, index })
  const facts = digest(journal({ nodes: [node("each", "agent")] }, { id: "late" }, [
    [1, "run_started", {}], [1, "node_started", { node: "each", visit: 1, items: ["a", "b"] }],
    [1, "attempt_started", { ...at(0), model: "xai/a" }], [1, "attempt_started", { ...at(1), model: "xai/a" }],
    [2, "attempt_finished", { ...at(0), status: "failed", usage: { cost_usd: 0.25 } }],
    [2, "node_finished", { node: "each", visit: 1, status: "failed" }], [2, "run_finished", { status: "failed" }],
    [3, "attempt_spent", { ...at(1), usage: { cost_usd: 0.5 } }],
  ]), "late")!
  const { nodes, total } = computeStats([facts], { days: 7, now: T0 + 60_000 })
  assert.deepEqual([nodes[0]!.cost_usd, total.cost_usd], [0.75, 0.75])
})
