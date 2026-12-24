import { test } from "node:test"
import assert from "node:assert/strict"
import { needItem, partName } from "../../../apps/openflow/src/model/node-text.ts"
import { groupPacks } from "../../../apps/openflow/src/packs/model.ts"
import { sentence } from "../../../apps/openflow/src/replay/model/words.ts"
import { attemptsOf, cellName, changeOf, cellTime, costText, passedText } from "../../../apps/openflow/src/settings/evals/evals.ts"
import { callsOf } from "../../../apps/openflow/src/screens/model/calls.ts"
import type { FlowEvent, NodeState } from "../../../src/flow/types.ts"
import type { EvalResult, NeedItem, PackRow } from "../../../src/flow/web/contract.ts"

const proposals = [{ id: "A", index: 2 }, { id: "B", index: 0 }] as NodeState["proposals"]

test("the parts of a step are proposals by letter, or items", () => {
  assert.equal(partName(2, { proposals }), "proposal A")
  assert.equal(partName(3, { proposals }), "the pick")
  assert.equal(partName(2, {}), "item 3")
})

test("picking a proposal is a question about the whole step", () => {
  const need = (picking?: boolean) => ({ index: 3, request: { picking } }) as unknown as NeedItem
  assert.equal(needItem(need(true)), "")
  assert.equal(needItem(need()), ", item 4")
  const event = (type: string, data: object) => ({ seq: 1, ts: "", type, data }) as unknown as FlowEvent
  const say = (e: FlowEvent) => sentence(e, () => "Write", undefined, (_, index) => partName(index, { proposals }))
  assert.equal(say(event("node_waiting", { node: "w", index: 3, request: { picking: true } })), "Write is waiting for a person")
  assert.equal(say(event("attempt_started", { node: "w", index: 0, attempt: 1, visit: 1 })), "Write, proposal B, started")
})

test("a cost that is not known is never shown as nothing", () => {
  assert.equal(costText(0, 4), "Not known")
  assert.match(costText(1.5, 1), /1\.50.*, 1 call not priced$/)
  assert.equal(costText(0.001, 0), "under $0.01")
})

test("a cell is named by what varied, and the failed attempt comes first", () => {
  const cells = [{ model: "a/x", prompt: "current" }, { model: "a/x", prompt: "short.md" }]
  assert.deepEqual(cells.map((c) => cellName(c, cells)), ["Its own", "short.md"])
  assert.equal(cellName(cells[0]!, [cells[0]!, { model: "b/y", prompt: "current" }]), "a/x")
  assert.equal(cellName(cells[1]!, [cells[1]!, { model: "b/y", prompt: "current" }]), "a/x, short.md")
  const attempts = [{ n: 1, status: "passed" }, { n: 2, status: "failed" }].map((a) => ({ ...a, case: "one", ...cells[0] }))
  assert.deepEqual(attemptsOf({ attempts } as unknown as EvalResult, "one", cells[0]!).map((a) => a.n), [2, 1])
  assert.equal(passedText(3, 4, 1), "3 of 4, 1 did not run")
  assert.equal(cellTime({ passed: 1, failed: 1, errors: 0, ms: 3000 } as Parameters<typeof cellTime>[0]), "1.5s")
})

test("packs stand by kind of work, those of the project first and an unknown field last", () => {
  const pack = (name: string, field = name) => ({ name, field }) as PackRow
  const groups = groupPacks([pack("sales"), pack("legal"), pack("mine", "beekeeping"), pack("support")], (p) => p.name === "legal")
  assert.deepEqual(groups.map(([title, list]) => [title, list.map((p) => p.name)]), [["In your project", ["legal"]], ["Customers and sales", ["sales", "support"]], ["Other", ["mine"]]])
})

test("only a case that ran both times and is comparable did better or worse", () => {
  const change = (before?: string, after?: string, comparable = true) => changeOf({ before, after, comparable })
  assert.equal(change("1 of 3", "2 of 4"), "better")
  assert.equal(change("3 of 3", "2 of 3, 1 did not run"), "worse")
  assert.equal(change("1 of 1", "3 of 3"), "same")
  for (const none of [change("0 of 1", "1 of 1", false), change(undefined, "1 of 1"), change("did not run", "1 of 1")]) assert.equal(none, "none")
})

test("the tools of one visit, up to the moment shown", () => {
  const called = (seq: number, visit: number, minute: number, ok = true) => ({ seq, ts: `2026-01-01T10:0${minute}:00Z`, type: "tool_called", data: { node: "reply", visit, connection: "desk", tool: "search", ok } }) as unknown as FlowEvent
  const events = [called(1, 1, 0), called(2, 2, 1), called(3, 2, 2, false)]
  assert.deepEqual(callsOf(events, "reply", 2, null).map((c) => [c.seq, c.ok]), [[2, true], [3, false]])
  assert.deepEqual(callsOf(events, "reply", 2, Date.parse("2026-01-01T10:01:30Z")).map((c) => c.seq), [2])
  assert.deepEqual(callsOf(events, "other", 2, null), [])
})
