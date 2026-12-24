import assert from "node:assert/strict"
import { test } from "node:test"
import { conditions, references } from "../../../apps/openflow/src/edit/model/available.ts"
import { dropDraft, findDraft, saveDraft, type Store } from "../../../apps/openflow/src/edit/model/draft.ts"
import { modelOf } from "../../../apps/openflow/src/edit/model/graph.ts"
import { canRedo, push, redo, seal, start, textOf, undo, undoLabel } from "../../../apps/openflow/src/edit/model/history.ts"
import { place } from "../../../apps/openflow/src/edit/model/problems.ts"
import { fieldsOf, schemaOf } from "../../../apps/openflow/src/edit/model/shape.ts"
import { diffLines, keepLayout } from "../../../apps/openflow/src/edit/model/text.ts"

test("typing in one field is one undo step", () => {
  let h = start("a")
  h = push(h, "ab", "Edit title", "title")
  h = push(h, "abc", "Edit title", "title")
  assert.equal(textOf(undo(h)), "a")
  h = seal(h)
  h = push(h, "abcd", "Edit title", "title")
  assert.equal(textOf(undo(h)), "abc")
  assert.equal(undoLabel(h), "Edit title")
  const back = undo(h)
  assert.ok(canRedo(back))
  assert.equal(textOf(redo(back)), "abcd")
  assert.equal(canRedo(push(back, "z", "Delete")), false)
  assert.equal(textOf(push(push(start("a"), "ab", "l", "k"), "a", "l", "k")), "a")
})

test("a draft comes back only for the version it was made from", () => {
  const map = new Map<string, string>()
  const store: Store = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
  saveDraft(store, "x", { text: "mine", base: "h1" })
  assert.equal(findDraft(store, "x", "h1", "disk")?.text, "mine")
  assert.equal(findDraft(store, "x", "h2", "disk"), undefined)
  assert.equal(findDraft(store, "x", "h1", "mine"), undefined)
  dropDraft(store, "x")
  assert.equal(findDraft(store, "x", "h1", "disk"), undefined)
  assert.equal(findDraft(undefined, "x", "h1", "disk"), undefined)
})

test("problems land on their step, edge or the flow", () => {
  const model = modelOf("version: 1\nnodes:\n  a: { type: wait }\n  b: { type: wait }\nedges:\n  - a -> b -> a\n", "x")!
  const bad = (path: string, message = "m") => ({ path, message, severity: "error" as const })
  const placed = place([bad("nodes.a.duration"), bad("edges.0"), bad("edges", 'loop edge a->b: "b" is not'), bad("title"), bad("nodes.zz")], model)
  assert.equal(placed.marks.a!.length, 1)
  assert.equal(placed.marks["a->b"]!.length, 2)
  assert.equal(placed.marks["b->a"]!.length, 1)
  assert.deepEqual(placed.flow.map((p) => p.path), ["title", "nodes.zz"])
})

test("references and conditions come from the steps around", () => {
  const model = modelOf("version: 1\ninputs: { issue: { type: string } }\nnodes:\n  review: { type: agent, prompt: p, output: { type: object, properties: { verdict: { type: string, enum: [accept, reject] }, done: { type: boolean } } } }\n  ask: { type: human, prompt: p }\nedges: [review -> ask]\n", "x")!
  assert.deepEqual(references(model, "ask").map((r) => r.value), ["inputs.issue", "nodes.review.output.verdict", "nodes.review.output.done"])
  assert.deepEqual(conditions(model, "review"), ["output.verdict == 'accept'", "output.verdict == 'reject'", "output.done", "!output.done"])
  assert.deepEqual(conditions(model, "ask"), ["output.choice == 'approve'", "output.choice == 'reject'"])
})

test("output shapes are a list when they are simple and YAML otherwise", () => {
  const schema = { type: "object", required: ["verdict"], properties: { verdict: { type: "string", enum: ["a", "b"] }, notes: { type: "string" } } }
  assert.deepEqual(schemaOf(fieldsOf(schema)!), schema)
  assert.equal(fieldsOf({ type: "array", items: { type: "string" } }), undefined)
  assert.equal(fieldsOf({ type: "object", properties: { a: { type: "object", properties: {} } } }), undefined)
  assert.deepEqual(fieldsOf(undefined), [])
})

test("layout is kept and differences are listed", () => {
  assert.equal(keepLayout("a: [x]\nb: 1\n\nc: 2", "a: [ x ]\nb: 1\n\nc: 2", "a: [ x ]\nb: 3\n\nc: 2"), "a: [x]\nb: 3\n\nc: 2")
  assert.deepEqual(diffLines("a\nb\nc", "a\nB\nc", 0).map((l) => l.kind), ["gap", "removed", "added", "gap"])
})
