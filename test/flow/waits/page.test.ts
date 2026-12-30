import assert from "node:assert/strict"
import { test } from "node:test"
import { nodeDetail, stopDetail } from "../../../apps/openflow/src/model/node-text.ts"
import { modelOf } from "../../../apps/openflow/src/edit/model/graph.ts"
import { renameNode } from "../../../apps/openflow/src/edit/model/nodes.ts"

const SOURCE = `version: 1
nodes:
  ask: { type: set, values: { id: x } }
  one: { type: wait, for: { record: { kind: order, id: "{{ nodes.ask.output.id }}", when: record.ref == nodes.ask.output.id } }, up_to: "{{ nodes.ask.output.id }}" }
  two: { type: wait, for: { check: { connection: ci, get: "/runs/{{ nodes.ask.output.id }}", when: result.id == nodes.ask.output.id } } }
  three: { type: wait, for: { files: { paths: "in/{{ nodes.ask.output.id }}", when: file.name == nodes.ask.output.id } } }
edges: [ask -> one, ask -> two, ask -> three]
`

test("renaming a step reaches what a wait looks for", () => {
  const renamed = renameNode(SOURCE, "ask", "asked")
  const text = typeof renamed === "string" ? renamed : JSON.stringify(renamed)
  assert.doesNotMatch(text, /nodes\.ask\./)
  assert.equal(text.match(/nodes\.asked\.output\.id/g)!.length, 7)
})

test("a wait says on the page what it waits for", () => {
  const { nodes } = modelOf(SOURCE, "f")!.def
  const node = (id: string) => nodes.find((n) => n.id === id)!
  const said = (id: string) => nodeDetail(node(id))
  assert.equal(said("one"), "Waits for a record of order")
  assert.equal(said("two"), "Waits for an answer of ci")
  assert.equal(stopDetail(node("one")), "Wait for a record of order")
})
