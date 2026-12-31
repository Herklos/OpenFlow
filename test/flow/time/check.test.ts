import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { dueProblems } from "../../../src/flow/def/auto/due.ts"
import type { FlowDef } from "../../../src/flow/types.ts"
import { project } from "../run/helpers.ts"

function problems(flow: string, config = ""): string {
  const p = project({ f: flow }, config)
  return loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.map((x) => `${x.severity} ${x.path}: ${x.message}`).join("\n")
}

test("on_due must be an option, needs due, and may not lead to a commit", () => {
  assert.match(problems("version: 1\nnodes:\n  a: { type: human, prompt: p, on_due: reject }\n"), /on_due: needs `due`/)
  assert.match(problems("version: 1\nnodes:\n  a: { type: human, prompt: p, due: 1d, on_due: maybe }\n"), /no option "maybe"/)
  const merge = (when: string) => problems(`
version: 1
nodes:
  a: { type: human, prompt: p, due: 1d, on_due: approve }
  m: { type: script, run: git merge topic }
edges: [ { from: a, to: m, when: "output.choice == '${when}'" } ]
`)
  assert.match(merge("approve"), /leads to "m", which commits, merges or pushes/)
  assert.equal(merge("reject"), "")
})

test("writes are recognised by their shape", () => {
  const def = (node: object) => ({
    name: "f", nodes: [{ id: "a", type: "human", fields: {}, on_due: "approve" }, { id: "w", ...node }], edges: [{ id: "a->w", from: "a", to: "w", on: "success" }],
  }) as unknown as FlowDef
  const found = (node: object) => dueProblems(".", new Map(), def(node)).length
  assert.equal(found({ type: "http", method: "POST" }), 1)
  assert.equal(found({ type: "http", method: "HEAD" }), 0)
  assert.equal(found({ type: "tool", effect: "write", tool: "t" }), 1)
  assert.equal(found({ type: "tool", effect: "read", tool: "t" }), 0)
})

test("expressions, dates and saved keys are checked", () => {
  const text = problems(`
version: 1
nodes:
  a: { type: set, values: { x: "{{ summ([1]) }}", y: "{{ state.nothing }}" }, save: [x, z] }
  w: { type: wait, until: tomorrow }
`)
  assert.match(text, /unknown function "summ"/)
  assert.match(text, /no set node saves "nothing"/)
  assert.match(text, /"z" is not one of this node's values/)
  assert.match(text, /nodes\.w\.until: must be a date/)
})

test("files and webhook triggers are checked", () => {
  const flow = (trigger: string) => `version: 1\ntriggers: [ ${trigger} ]\nnodes:\n  a: { type: set, values: {} }\n`
  assert.match(problems(flow("{ type: files, paths: [../x/**] }")), /inside the project/)
  assert.match(problems(flow("{ type: webhook, secret: hok }"), "secrets: { hook: { env: NOPE_HOOK } }"), /no secret "hok".*hook/)
  assert.match(problems(flow("{ type: webhook, secret: hook }"), "secrets: { hook: { env: NOPE_HOOK } }"), /NOPE_HOOK is not set/)
  process.env.SHORT_HOOK = "abc"
  try { assert.match(problems(flow("{ type: webhook, secret: hook }"), "secrets: { hook: { env: SHORT_HOOK } }"), /SHORT_HOOK is shorter than \d+ characters/) } finally { delete process.env.SHORT_HOOK }
})
