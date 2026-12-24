import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { parse, project } from "./fixture.ts"

const where = (problems: { path: string; line?: number; column?: number }[], path: string) => {
  const found = problems.find((p) => p.path === path)
  return found && [found.line, found.column]
}

test("problems carry the line and column of their key, or of the nearest parent", () => {
  const { problems } = parse(`version: 1
nodes:
  - id: a
    type: agent
    promt: hi
edges:
  - a -> nope
`)
  assert.deepEqual(where(problems, "nodes.a.promt"), [5, 5])
  assert.deepEqual(where(problems, "nodes.a.prompt"), [3, 5])
  assert.deepEqual(where(problems, "edges.0"), [7, 5])
})

test("cross-flow and config problems have positions too", () => {
  const { root } = project({
    "config.yaml": "version: 1\nrunz: 1\n",
    "flows/a.yaml": "version: 1\nnodes:\n  call: { type: flow, flow: b, inputs: { no: 1 } }\n",
    "flows/b.yaml": "version: 1\nnodes:\n  x: { type: set, values: {} }\n",
  })
  const { config, problems } = loadConfig(root)
  assert.deepEqual(where(problems, "runz"), [2, 1])
  assert.deepEqual(where(loadFlows(root, config)[0]!.problems, "nodes.call.inputs.no"), [3, 42])
})

test("an output path the source's schema does not have is a warning", () => {
  const { problems, def } = parse(`version: 1
inputs: { x: { type: string } }
nodes:
  review:
    type: agent
    prompt: go
    output: { type: object, required: [verdict], properties: { verdict: { type: string }, list: { type: array, items: { type: object, properties: { id: { type: string } } } } } }
  plain: { type: agent, prompt: go }
  each: { type: agent, prompt: "{{ item }}", for_each: "[1]", output: { type: object, properties: { ok: { type: boolean } } } }
  say:
    type: set
    values:
      good: "{{ nodes.review.output.verdict }} {{ nodes.review.output.list[0].id }} {{ nodes.review.output.list.length }} {{ nodes.plain.output.text }} {{ nodes.each.output[0].ok }}"
      a: "{{ nodes.review.output.verdit }}"
      b: "{{ nodes.review.output.list[0].name }}"
      c: "{{ nodes.plain.output.verdict }}"
      d: "{{ nodes.each.output.ok }}"
edges:
  - review -> plain -> each
  - { from: each, to: say, when: "len(output) > 0" }
  - { from: review, to: say, when: "output.score > 1" }
`)
  assert.ok(def)
  assert.ok(problems.every((p) => p.severity === "warning"))
  assert.deepEqual(problems.map((p) => p.path).sort(), ["edges.2.when", "nodes.say.values.a", "nodes.say.values.b", "nodes.say.values.c", "nodes.say.values.d"])
  assert.match(problems.find((p) => p.path === "nodes.say.values.a")!.message, /"review" has no "verdit": it has verdict, list/)
})
