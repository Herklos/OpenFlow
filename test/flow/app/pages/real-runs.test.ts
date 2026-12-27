// What a run with a real model puts on screen: the agent's log, costs, refused calls and attempts to come.
import assert from "node:assert/strict"
import { test } from "node:test"
import { asDrawn, waitsToStart } from "../../../../apps/openflow/src/model/status.ts"
import { usageText } from "../../../../apps/openflow/src/model/format.ts"
import { providerState } from "../../../../apps/openflow/src/settings/providers.ts"
import { agentAdds, agentLog, callParts, callRefused, grouped, usedSoFar, withoutAnswer } from "../../../../apps/openflow/src/screens/model/agent-log.ts"
import { errorHelp, nextTry } from "../../../../apps/openflow/src/screens/model/attempts.ts"
import { shownAddress, shownAs } from "../../../../apps/openflow/src/screens/model/shown.ts"
import { costBySteps, shortCount, spentText } from "../../../../apps/openflow/src/screens/model/spent.ts"
import type { FlowEvent, FlowNode, NodeState, RunState } from "../../../../src/flow/types.ts"

const LOG = `rest of a line that was cut
[status] session
[text] I look first.

Then I write.
[tool] shell ls -la
[tool] read notes/a.md
[status] usage 11200 180 0.0242
[status] call refused, try 2 at 2026-01-01T00:00:05.000Z: Too many requests
[status] call refused, try 3 at 2026-01-01T00:00:09.000Z: Too many requests
`

test("the log of an agent is read as what it said and did", () => {
  const entries = agentLog(LOG)!
  assert.deepEqual(entries.map((e) => e.kind), ["text", "tool", "tool", "status", "status"])
  assert.equal(entries[0]!.text, "I look first.\n\nThen I write.")
  assert.deepEqual(grouped(entries), [
    { kind: "text", text: "I look first.\n\nThen I write." },
    { kind: "tools", calls: ["shell ls -la", "read notes/a.md"] },
    { kind: "status", text: "The provider refused the call: Too many requests", times: 2 },
  ])
  assert.deepEqual(callParts("shell ls -la"), { tool: "shell", what: "ls -la" })
  assert.equal(agentLog("plain output of a script\n"), null)
  assert.deepEqual(agentLog("[status] session\n"), [])
  assert.match(agentLog("[status] a/b failed (overloaded.), trying c/d\n")![0]!.text, /^a\/b failed: overloaded\. Went on with c\/d\.$/)
})

test("what is used so far, and a call that waits to be made again", () => {
  assert.deepEqual(usedSoFar(LOG), { input_tokens: 11200, output_tokens: 180, cost_usd: 0.0242 })
  assert.equal(usedSoFar(`${LOG}[status] session\n[text] Again.\n`), undefined, "another attempt")
  assert.equal(agentLog(`${LOG}[status] session\n`)!.at(-1)!.text, "Started again.")
  assert.equal(usedSoFar("[text] usage 1 2 3\n"), undefined)
  assert.deepEqual(callRefused(LOG), { n: "3", at: Date.parse("2026-01-01T00:00:09.000Z"), why: "Too many requests" })
  assert.equal(callRefused(`${LOG}[text] It went through.\n`), undefined)
})

test("the answer is not told twice", () => {
  assert.equal(withoutAnswer('Found it.\n\n```json\n{"a": [1]}\n```\n'), "Found it.")
  assert.equal(withoutAnswer("```js\nlet a = 1\n```"), "```js\nlet a = 1\n```")
  assert.equal(agentAdds([{ kind: "text", text: '```json\n{"a":1}\n```' }], { a: 1 }), false)
  assert.equal(agentAdds([{ kind: "text", text: "All good" }], { text: "All good" }), false)
  assert.equal(agentAdds([{ kind: "tool", text: "shell ls" }, { kind: "text", text: "All good" }], { text: "All good" }), true)
})

const event = (seq: number, type: string, data: object): FlowEvent => ({ seq, ts: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(), type, data: data as never, prev: "", hash: "" })

test("the cost of each step counts every attempt, the dearest first", () => {
  const usage = (cost_usd: number) => ({ input_tokens: 1000, output_tokens: 100, cost_usd })
  const events = [
    event(1, "attempt_started", { node: "read" }), event(3, "attempt_finished", { node: "read", status: "failed", usage: usage(0.01) }),
    event(4, "attempt_started", { node: "read" }), event(5, "attempt_finished", { node: "read", status: "succeeded", usage: usage(0.02) }),
    event(6, "attempt_started", { node: "check", index: 0 }), event(8, "attempt_finished", { node: "check", index: 0, status: "succeeded", usage: usage(0) }),
    event(9, "attempt_finished", { node: "script", status: "succeeded" }),
    event(10, "attempt_finished", { node: "last", status: "succeeded", usage: usage(1) }),
  ]
  const rows = costBySteps(events)
  assert.deepEqual(rows.map((r) => [r.node, r.calls, r.failed, r.unpriced, r.ms]), [["last", 1, 0, 0, 0], ["read", 2, 1, 0, 3000], ["check", 1, 0, 1, 2000]])
  assert.deepEqual(costBySteps(events, Date.parse(events[3]!.ts)).map((r) => r.node), ["read"])
  assert.deepEqual([0, 0.0002, 0.0394, 2.5].map(spentText), ["$0.000", "under $0.001", "$0.039", "$2.50"])
  assert.deepEqual([12, 1250, 42_200, 999_900, 2_340_000].map(shortCount), ["12", "1.3k", "42k", "1.0M", "2.3M"])
  assert.match(usageText(usage(0)), /no price known$/)
})

const node = { id: "a", type: "agent", provider: "opencode", retry: { max: 3, delay_ms: 10_000, backoff: 2 } } as unknown as FlowNode
const state = (over: Partial<NodeState>): NodeState => ({ id: "a", status: "running", visit: 1, attempts: [], children: [], started_at: "2026-01-01T00:00:00.000Z", ...over })

test("a step whose work has not begun is drawn as queued", () => {
  assert.equal(waitsToStart(node, state({})), true)
  const at = (started_at: string) => state({ attempts: [{ n: 1, started_at, status: "running" }] })
  assert.equal(waitsToStart(node, at("2026-01-01T00:00:00.004Z")), false)
  assert.equal(waitsToStart(node, at("2025-12-31T23:00:00.000Z")), true, "the attempt is of an earlier visit")
  const run = { def: { nodes: [node] }, nodes: { a: state({}) } } as unknown as RunState
  assert.equal(asDrawn(run).nodes.a!.status, "queued")
})

test("the next attempt is announced with the wait of the engine", () => {
  const failed = (n: number, error?: object) => state({ status: "retrying", attempts: [{ n, started_at: "2026-01-01T00:00:00.000Z", ended_at: "2026-01-01T00:01:00.000Z", status: "failed", error: error as never }] })
  const end = Date.parse("2026-01-01T00:01:00.000Z")
  assert.deepEqual(nextTry(node, failed(2)), { at: end + 10_000, n: 3, left: 2 }, "attempt 2 is the first that failed: the one before was interrupted")
  const twice = failed(2)
  twice.attempts.unshift({ ...twice.attempts[0]!, n: 1 })
  assert.deepEqual(nextTry(node, twice), { at: end + 20_000, n: 3, left: 1 })
  assert.equal(nextTry(node, failed(1, { retry_after_ms: 60_000 }))!.at, end + 60_000)
  assert.equal(nextTry(node, state({})), undefined)
  assert.equal(errorHelp({ code: "auth", message: "401" }, "f")!.href, "/settings?section=providers")
  assert.equal(errorHelp({ code: "toString", message: "" }, "f"), undefined)
})

test("a provider that refused is not said to be signed in", () => {
  const offer = { signed_in: true } as never
  assert.equal(providerState(offer).word, "Signed in")
  assert.equal(providerState(offer, { code: "auth" }).word, "Sign-in refused")
})

test("files beside a question are asked for by number, and only safe kinds are drawn", () => {
  const as = (type: string | undefined, more = {}) => shownAs({ name: "x", path: "x", type, size: 10, ...more })
  assert.deepEqual(["image/jpeg", "application/pdf", "text/plain; charset=utf-8", "image/svg+xml", "text/html", undefined].map((t) => as(t)), ["picture", "pdf", "text", "file", "file", "file"])
  assert.equal(as("text/plain", { size: 1e6 }), "file")
  assert.equal(as("image/png", { missing: true }), "missing")
  assert.equal(shownAddress({ run: "r-1", node: "ask it" }, 2), "/runs/r-1/shown/ask%20it/2")
  assert.equal(shownAddress({ run: "r-1", node: "ask", index: 0 }, 0), "/runs/r-1/shown/ask/0?index=0")
})
