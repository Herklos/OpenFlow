import assert from "node:assert/strict"
import { test } from "node:test"
import { read } from "../../../apps/openflow/src/edit/model/doc.ts"
import { setEdge } from "../../../apps/openflow/src/edit/model/edges.ts"
import { setField } from "../../../apps/openflow/src/edit/model/fields.ts"
import { newFlow } from "../../../apps/openflow/src/edit/model/kinds.ts"
import { addStep, deleteNode, isPlaceholder, renameNode } from "../../../apps/openflow/src/edit/model/nodes.ts"
import { newFlowSource } from "../../../apps/openflow/src/model/new-flow.ts"

// Keys this editor has no field for: every edit has to leave them, and the comments, where they were.
const source = `version: 1
title: Kept
budget: { usd: 5 } # money
screens:
  # the owner's screen
  board: { title: Board, show: [outputs] }
triggers:
  - { type: flow, flow: other, on: succeeded } # after that one
  - type: git
    branch: main # only main
    paths: ["src/**"]
nodes:
  build:
    type: agent
    access: read # no writing
    prompt: Build it.
  each:
    type: script
    run: echo {{ item }}
    for_each:
      items: inputs.files
      on_error: continue # keep going
      key: item.name
      needs: item.after
  review:
    type: agent
    prompt: Review it.
  spare:
    type: wait
    duration: 1s
edges:
  - build -> each
  - { from: each, to: review, when: "true", weight: 2 } # weighted
  # try again
  - { from: review, to: build, on: failure, loop: { max: 3, renew: true } } # renewed
  - review -> spare
`

type Data = { [key: string]: any }
const data = (text: string) => read(text) as Data
const comments = ["# money", "# the owner's screen", "# after that one", "# only main", "# no writing", "# keep going", "# weighted", "# try again", "# renewed"]

function kept(text: string, ids = { build: "build", review: "review" }): void {
  const now = data(text)
  const before = data(source)
  for (const key of ["budget", "screens", "triggers"]) assert.deepEqual(now[key], before[key], key)
  assert.equal(now.nodes[ids.build].access, "read")
  const { items: _items, ...each } = now.nodes.each.for_each
  assert.deepEqual(each, { on_error: "continue", key: "item.name", needs: "item.after" })
  for (const comment of comments) assert.ok(text.includes(comment), `lost ${comment}:\n${text}`)
  const edges = now.edges.filter((e: unknown) => typeof e === "object") as Data[]
  assert.deepEqual(edges.filter((e) => e.weight !== undefined).map((e) => e.weight), [2])
  assert.deepEqual(edges.filter((e) => e.loop).map((e) => e.loop.renew), [true])
}

test("unknown keys survive editing a condition and a loop limit", () => {
  kept(source)
  let text = setEdge(source, "each->review", "when", "output.ok")
  text = setEdge(text, "review->build", "max", 5)
  text = setEdge(text, "review->build", "when", "output.again")
  kept(text)
  assert.deepEqual(data(text).edges[2].loop, { max: 5, renew: true })
  kept(setField(source, { kind: "node", id: "each" }, ["for_each", "items"], "inputs.other"))
})

test("unknown keys survive renaming a step", () => {
  const text = renameNode(renameNode(source, "build", "make"), "review", "check")
  kept(text, { build: "make", review: "check" })
  assert.deepEqual(data(text).edges[2], { from: "check", to: "make", on: "failure", loop: { max: 3, renew: true } })
})

test("unknown keys survive inserting a step on a line", () => {
  for (const edge of ["build->each", "each->review", "review->build", "review->spare"]) kept(addStep(source, { edge }, "set").source)
  const weighted = data(addStep(source, { edge: "each->review" }, "set").source).edges
  assert.deepEqual(weighted.slice(1, 3), [{ from: "each", to: "values", when: "true", weight: 2 }, "values -> review"])
  const looped = data(addStep(source, { edge: "review->build" }, "set").source).edges
  assert.deepEqual(looped.slice(2, 4), [{ from: "review", to: "values", on: "failure" }, { from: "values", to: "build", loop: { max: 3, renew: true } }])
})

test("unknown keys survive deleting another step", () => {
  for (const join of [true, false]) kept(deleteNode(source, "spare", join))
  // Joining across a step keeps what the line into it said.
  const joined = data(deleteNode(source, "review", true)).edges
  assert.deepEqual(joined[1], { from: "each", to: "spare", when: "true", weight: 2 })
})

test("a step added beside another is written after it", () => {
  const two = addStep(newFlow("demo"), null, "script")
  const first = addStep(two.source, { after: two.id }, "wait")
  const second = addStep(first.source, { after: two.id }, "set")
  assert.deepEqual(Object.keys(data(second.source).nodes), ["script", "wait", "values"])
})

test("the first step takes the place of an untouched placeholder, and only of that", () => {
  const fresh = newFlowSource("New")
  assert.equal(isPlaceholder(fresh), true)
  for (const where of [null, { after: "start" }]) {
    const added = addStep(fresh, where, "agent")
    assert.deepEqual(Object.keys(data(added.source).nodes), ["agent"])
    assert.deepEqual(data(added.source).edges, [])
  }
  const touched = setField(fresh, { kind: "node", id: "start" }, ["values", "note"], "Mine")
  assert.equal(isPlaceholder(touched), false)
  assert.deepEqual(Object.keys(data(addStep(touched, { after: "start" }, "agent").source).nodes), ["start", "agent"])
  assert.equal(isPlaceholder(newFlow("demo")), false)
})

test("an input written as its type stays so, and is written out when a setting of it is", async () => {
  const { modelOf } = await import("../../../apps/openflow/src/edit/model/graph.ts")
  const short = "version: 1\ninputs:\n  q: string # the question\n  n: number\nnodes:\n  a: { type: set, values: {} }\n"
  assert.deepEqual(modelOf(short, "f")!.def.inputs, { q: { type: "string" }, n: { type: "number" } })
  const made = setField(short, { kind: "flow" }, ["inputs", "n", "required"], true)
  assert.match(made, /q: string # the question\n  n:\n    type: number\n    required: true\n/)
})
