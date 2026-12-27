// Why something waits, what a cap did, values to check, and people who may be on record already.
import assert from "node:assert/strict"
import { test } from "node:test"
import { doubtOf, stillDoubted } from "../../../../apps/openflow/src/forms/doubt.ts"
import { asDrawn, waitsToStart } from "../../../../apps/openflow/src/model/status.ts"
import { known, offers, whoIs } from "../../../../apps/openflow/src/records/model/like.ts"
import { errorHelp, nextTry } from "../../../../apps/openflow/src/screens/model/attempts.ts"
import { cutByCap, waitOf, waitText } from "../../../../apps/openflow/src/screens/model/waits.ts"
import { sentence } from "../../../../apps/openflow/src/replay/model/words.ts"
import type { FlowEvent, FlowNode, HeldWhy, InputSpec, NodeState, RunState } from "../../../../src/flow/types.ts"

const since = "2026-01-01T00:00:00.000Z"
const node = (type: string) => ({ id: "a", type, retry: { max: 3, delay_ms: 1000, backoff: 2 } }) as unknown as FlowNode
const state = (over: object) => ({ id: "a", status: "running", visit: 1, attempts: [], children: [], started_at: since, ...over }) as NodeState

test("a step with a reason to wait is drawn as queued, whatever its type", () => {
  assert.equal(waitsToStart(node("http"), state({})), false)
  const held = state({ held: { why: "flow_slots", since } })
  assert.equal(waitsToStart(node("http"), held), true)
  assert.equal(asDrawn({ def: { nodes: [node("http")] }, nodes: { a: held } } as unknown as RunState).nodes.a!.status, "queued")
  const oneAtWork = state({ held: { why: "slots", since }, attempts: [{ n: 1, index: 0, started_at: since, status: "running" }] })
  assert.equal(waitsToStart(node("agent"), oneAtWork), false, "another item of it is at work")
  assert.equal(waitOf(state({ held: { why: "paused", since } })), undefined, "a paused run says so itself")
})

test("each reason to wait is one sentence, with a way on when there is something to do", () => {
  const say = (why: string, name?: string) => waitText({ why: why as HeldWhy, for: name, since })
  assert.match(say("flow_slots", "4").say, /4 at a time/)
  assert.match(say("cap", "all").say, /daily cap of everything/)
  assert.match(say("cap", "flow:build").say, /daily cap of the flow build\./)
  assert.equal(say("cap").href, "/settings?section=spending")
  assert.match(say("provider", "xai").say, /^It waits for xai/)
  assert.equal(say("slots").href, undefined)
  assert.equal(say("something new").say, waitText(undefined).say, "a reason this page does not know")
  assert.notEqual(waitText(undefined, "run").say, waitText(undefined).say)
})

test("an attempt stopped at a cap is no failure and does not use up a try", () => {
  assert.equal(cutByCap("over_budget"), true)
  assert.equal(cutByCap("budget"), false)
  assert.match(errorHelp({ code: "over_budget", message: "" }, "f")!.say, /Nothing went wrong/)
  const attempt = (n: number, code: string) => ({ n, started_at: since, ended_at: since, status: "failed", error: { code, message: "" } })
  assert.equal(nextTry(node("agent"), state({ status: "retrying", attempts: [attempt(1, "over_budget"), attempt(2, "provider_error")] }))!.left, 2)
})

test("values read with doubt are marked until the person changes them", () => {
  const fields = { total: { type: "number" }, due: { type: "string" } } as unknown as Record<string, InputSpec>
  const doubt = doubtOf({ fields, uncertain: ["total", "vendor", "toString"] })
  assert.deepEqual(doubt, ["total"], "only fields of the question")
  assert.deepEqual(doubtOf({ fields }), [])
  assert.deepEqual(stillDoubted(doubt, { total: "12" }, { total: "12" }), ["total"])
  assert.deepEqual(stillDoubted(doubt, { total: "12" }, { total: "120" }), [])
})

test("who a form is about is looked for once it is typed out", () => {
  const specs = { mail: { type: "string", format: "email" }, phone: { type: "string" }, name: { type: "string" } }
  assert.deepEqual(whoIs(specs, { mail: "ana@", phone: "061", name: "An" }), {})
  assert.equal(known({}), false)
  assert.deepEqual(whoIs(specs, { mail: " ana@example.com ", phone: "+33 6 12 34", name: "Ana" }), { email: "ana@example.com", phone: "+33 6 12 34", name: "Ana" })
  assert.deepEqual(whoIs({}, { name: "not a field" }, "Ana Ruiz"), { name: "Ana Ruiz" })
  assert.equal(offers({ type: "link", kind: "contact", like: true }), true)
  assert.equal(offers({ type: "link", kind: "contact", like: true, many: true }), false)
  assert.equal(offers({ type: "link", kind: "contact" }), false)
})

test("the replay tells a stop at a cap and a wait in words", () => {
  const say = (type: string, data: object) => sentence({ seq: 1, ts: since, type, data, prev: "", hash: "" } as unknown as FlowEvent, () => "Write")
  assert.equal(say("attempt_finished", { node: "a", attempt: 1, status: "failed", error: { code: "over_budget" } }), "Write was stopped at a spending cap")
  assert.equal(say("attempt_finished", { node: "a", attempt: 1, status: "failed", error: { code: "auth" } }), "Write failed attempt 1")
  assert.equal(say("node_held", { node: "a", why: "slots" }), "Write waits to start")
  assert.equal(say("run_held", { why: "runs", for: "4" }), "the run waits for its turn")
})
