import { test } from "node:test"
import assert from "node:assert/strict"
import { withHeld } from "../../../apps/openflow/src/screens/model/held.ts"
import { chatStage, messagesOf } from "../../../apps/openflow/src/screens/model/talk.ts"
import { fileUnused, grants, toggled, withGrant } from "../../../apps/openflow/src/edit/model/steps.ts"
import { fromPlan } from "../../../apps/openflow/src/records/model/import.ts"
import type { ChatNode, ChatState } from "../../../src/flow/types.ts"
import type { NeedItem } from "../../../src/flow/web/contract.ts"

const node = { id: "talk", type: "chat", max_turns: 2, options: [{ id: "done", label: "Done" }] } as unknown as ChatNode
const chat = (more: Partial<ChatState> = {}): ChatState => ({ messages: [], replying: false, turns: 1, ...more })

test("a conversation says whose turn it is and why it cannot go on", () => {
  assert.deepEqual(chatStage(chat(), node, false), { ended: false, draft: false, full: false, busy: undefined, failed: undefined, closed: undefined })
  assert.equal(chatStage(chat({ replying: true }), node, false).busy, "The agent is writing")
  assert.match(chatStage(chat({ turns: 2 }), node, false).closed!, /2 answers/)
  assert.equal(chatStage(chat({ ending: { choice: "done", note: "", by: "owner" } }), node, false).busy, "The agent is writing the result")
  assert.equal(chatStage(chat({ ending: { choice: "done", note: "", by: "owner" }, draft: {} }), node, false).draft, true)
  // A result can still be put right when no reply is left.
  assert.equal(chatStage(chat({ turns: 2, draft: {} }), node, false).closed, undefined)
  assert.equal(chatStage(chat({ error: { code: "x", message: "It broke." } }), node, false).failed, "It broke.")
  assert.equal(chatStage(chat({ replying: true }), node, true).ended, true)
})

test("messages of the past are left out of a replay", () => {
  const said = chat({ messages: [{ by: "agent", text: "a", at: "2026-01-01T10:00:00Z" }, { by: "person", text: "b", at: "2026-01-01T11:00:00Z" }] })
  assert.deepEqual(messagesOf(said, null).map((m) => [m.who, m.own]), [["Agent", false], ["You", true]])
  assert.equal(messagesOf(said, Date.parse("2026-01-01T10:30:00Z")).length, 1)
})

test("a held request stays once, as the one it was", () => {
  const need = (run: string, since: string) => ({ run, flow: "f", node: "talk", request: { since } }) as unknown as NeedItem
  const held = need("r1", "1")
  assert.deepEqual(withHeld([need("r2", "5")], [held, held]).map((n) => n.run), ["r2", "r1"])
  assert.deepEqual(withHeld([need("r1", "9")], [held]).map((n) => n.request.since), ["1"])
})

test("what an agent may use is written as shortly as it can be", () => {
  const value = ["notes", { name: "desk", tools: ["get_*"], write: "ask" }]
  assert.deepEqual(grants(value), [{ name: "notes", write: "refuse", tools: [] }, { name: "desk", write: "ask", tools: ["get_*"] }])
  assert.deepEqual(withGrant(value, "notes", { write: "ask" })[0], { name: "notes", write: "ask" })
  assert.deepEqual(withGrant(value, "desk", { write: "refuse", tools: [] }), ["notes", "desk"])
  assert.deepEqual(toggled(value, "name", "notes", false), [value[1]])
  assert.equal(toggled(["notes"], "name", "notes", false), undefined)
  assert.deepEqual(fileUnused("move"), ["format", "content", "columns", "header", "delimiter", "output"])
})

test("the server's plan of an import is counted and shown by row", () => {
  const answer = fromPlan({ kind: "deal", token: "t", columns: [{ column: "A", field: null, sample: "x" }], rows: [
    { row: 2, action: "update", id: "D-1", title: "One", changes: [{ field: "amount", from: 1, to: 2 }] }, { row: 3, action: "refused", message: "no" },
  ] }, "title")
  assert.deepEqual([answer.counts, answer.written, answer.rows[0]!.changes, answer.rows[1]!.problems], [{ create: 0, change: 1, same: 0, refuse: 1 }, false, { amount: [1, 2] }, ["no"]])
})
