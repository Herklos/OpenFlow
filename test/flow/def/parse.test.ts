import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { forwardIn, loopRegion, out, parseFlow, startNodes } from "../../../src/flow/def/index.ts"
import type { AgentNode, FlowDef } from "../../../src/flow/types.ts"
import { errors, parse, project } from "./fixture.ts"

const ok = (source: string, files: Record<string, string> = {}): FlowDef => {
  const flow = parse(source, files)
  assert.deepEqual(errors(flow), [])
  return flow.def!
}
const flow = (nodes: string, rest = "") => `version: 1\nnodes:\n${nodes}\n${rest}`
const two = "  a: {type: set, values: {}}\n  b: {type: set, values: {}}"

const example = `version: 1
title: Fix a bug
inputs:
  issue: { type: string, required: true }
nodes:
  build:
    type: agent
    provider: opencode
    model: xai/grok-4.7
    skills: [build]
    isolation: worktree
    prompt: |
      Fix this bug: {{ inputs.issue }}
      {{ nodes.review.output.notes }}
  test:
    type: script
    run: npm test
    worktree_of: build
  review:
    type: agent
    model: openai/gpt-6.2-sol
    independent_of: build
    worktree_of: build
    prompt_file: review.md
    output: { type: object, required: [verdict], properties: { verdict: { type: string, enum: [accept, reject] }, notes: { type: string } } }
  ask: { type: human, prompt: "Review rejected this three times: {{ nodes.review.output.notes }}" }
  approve: { type: human, prompt: "Merge {{ nodes.build.worktree.branch }}?" }
edges:
  - build -> test
  - test -> review
  - { from: test, to: build, on: failure, loop: { max: 3 } }
  - { from: review, to: approve, when: "output.verdict == 'accept'" }
  - { from: review, to: build, when: "output.verdict == 'reject'", loop: { max: 3 } }
  - { from: review, to: ask, on: exhausted }
`
const exampleFiles = { "prompts/review.md": "Review {{ inputs.issue }}", "skills/build/SKILL.md": "build" }

test("the example in FLOWS.md loads, with its graph", () => {
  const def = ok(example, exampleFiles)
  assert.equal((def.nodes[2] as AgentNode).prompt, "Review {{ inputs.issue }}")
  assert.deepEqual((def.nodes[2] as AgentNode).independent_of, ["build"])
  assert.deepEqual(startNodes(def), ["build"])
  assert.deepEqual(forwardIn(def, "build"), [])
  assert.deepEqual(out(def, "review").map((e) => e.id), ["review->approve", "review->build", "review->ask"])
  assert.deepEqual(loopRegion(def, "build").sort(), ["approve", "ask", "build", "review", "test"])
  assert.deepEqual(loopRegion(def, "approve"), ["approve"])
  assert.equal(parse(example, exampleFiles).hash, createHash("sha256").update(example).digest("hex"))
})

test("shorthands and node defaults", () => {
  const def = ok(`version: 1
timeout: 2h
triggers: [{type: schedule, every: 1d, while_waiting: start}]
defaults:
  agent: {model: m1, timeout: 5m, retry: 2, prompt: from-defaults}
  script: {sandbox: false, run: echo}
nodes:
  - {id: a, type: agent, prompt: own}
  - {id: b, type: agent, model: m2, retry: {max: 1, delay: 500ms, backoff: 3}, for_each: inputs, timeout_ms: 7, system_file: s.md}
  - {id: c, type: script, file: x.sh}
  - {id: d, type: human, prompt: hi, options: [yes, {id: later, label: Later, recommended: true}]}
  - {id: e, type: wait, duration: 30s}
  - {id: f, type: script, output: {type: object}}
edges:
  - a -> b -> c
  - {from: a, to: b, on: always, loop: null}
  - {from: c, to: b, loop: 3}
`, { "prompts/s.md": "sys", "scripts/x.sh": "true" })
  const [a, b, c, d, e, f] = def.nodes as any[]
  assert.deepEqual([a.prompt, a.model, a.timeout_ms, a.retry], ["own", "m1", 300000, { max: 2, delay_ms: 1000, backoff: 2 }])
  assert.deepEqual([b.model, b.timeout_ms, b.retry, b.system, b.prompt], ["m2", 7, { max: 1, delay_ms: 500, backoff: 3 }, "sys", "from-defaults"])
  assert.deepEqual(b.for_each, { items: "inputs", max_parallel: 4 })
  assert.deepEqual([c.file, c.run, c.sandbox, c.on_interrupt, c.output_as, c.ok_codes], ["x.sh", undefined, false, "ask", "text", [0]])
  assert.deepEqual(d.options, [{ id: "yes", label: "yes" }, { id: "later", label: "Later", recommended: true }])
  assert.deepEqual([e.duration_ms, e.on_interrupt, e.join], [30000, "rerun", "all"])
  assert.equal(f.output_as, "json")
  assert.equal(def.timeout_ms, 7200000)
  assert.deepEqual(def.triggers[0], { type: "schedule", every_ms: 86400000, while_waiting: "start", inputs: {} })
  assert.deepEqual(def.edges.map((x) => x.id), ["a->b", "b->c", "a->b#2", "c->b"])
  assert.deepEqual(def.edges[3]!.loop, { max: 3 })
})

test("each validation error", () => {
  const cases: [string, RegExp][] = [
    ["version: 1", /nodes: a flow needs at least one node/],
    ["version: 1\nnodes: {}", /at least one node/],
    [flow("  - {id: a, type: set, values: {}}\n  - {id: a, type: set, values: {}}"), /duplicate node id "a"/],
    [flow("  a: {type: set, values: {}}\n  a: {type: set, values: {}}"), /unique/],
    [flow("  A1: {type: set, values: {}}"), /invalid node id/],
    [flow("  __proto__: {type: set, values: {}}"), /invalid node id/],
    [flow(two, "edges: [a -> zz]"), /edges.0: edge to unknown node "zz"/],
    [flow(two, "edges: [a -> constructor]"), /unknown node "constructor"/],
    [flow(two, "edges: [a -> b, b -> a]"), /cycle needs a loop edge: a -> b -> a/],
    [flow(two, "edges: [a -> b, b -> a]"), /no start node/],
    [flow(two, "edges: [{from: a, to: b, loop: 2}]"), /"b" is not an ancestor of "a"/],
    [flow("  a: {type: script}"), /nodes.a.run: needs exactly one of/],
    [flow("  a: {type: script, run: x, file: y}"), /exactly one of/],
    [flow("  a: {type: agent, prompt: x, provider: nope}"), /unknown provider "nope"/],
    [flow("  a: {type: agent, prompt: x, skills: [ghost]}"), /unknown skill "ghost"/],
    [flow("  a: {type: flow, flow: demo}"), /subflow cycle/],
    [flow("  a: {type: set, values: {x: '{{ 1 + }}'}}"), /nodes.a.values.x: unexpected/],
    [flow(two, "edges: [{from: a, to: b, when: 'output =='}]"), /edges.0.when/],
    [flow("  a: {type: agent, prompt: '{{ inputs.nope }}'}"), /nodes.a.prompt: unknown input "nope"/],
    [flow("  a: {type: agent, prompt: '{{ nodes.zz.output }}'}"), /unknown node "zz"/],
    [flow("  a: {type: agent, prompt: '{{ item }}'}"), /only under for_each/],
    [flow("  a: {type: agent, prompt: '{{ output }}'}"), /only on an edge/],
    [flow("  a: {type: agent, prompt: '{{ input.x }}'}"), /unknown name "input"/],
    [flow(two, "outputs: {x: nodes.zz.output}"), /outputs.x: unknown node/],
    [flow("  a: {type: agent, prompt: x, independent_of: zz}"), /independent_of: unknown node "zz"/],
    [flow("  a: {type: agent, prompt: x, worktree_of: zz}"), /worktree_of: unknown node/],
    [flow("  a: {type: agent, prompt: x}\n  b: {type: script, run: x, worktree_of: a}"), /"a" has no worktree/],
    [flow("  a: {type: agent, prompt: x, worktree_of: b}\n  b: {type: agent, prompt: x, worktree_of: a}"), /has no worktree/],
    [flow("  a: {type: script, run: 'echo \"{{ run.id }}\"'}"), /nodes.a.run: .*quoted/],
    [flow("  a: {type: agent, promt: x}"), /unknown key "promt", did you mean "prompt"/],
    [flow(two, "edgs: []"), /did you mean "edges"/],
    [flow(two, "defaults: {agent: {modle: x}}"), /defaults.agent.modle: unknown key/],
    [flow("  a: {type: wait, duration: 5}"), /must be a duration/],
    [flow("  a: {type: wait}"), /duration: is required/],
    [flow("  a: {type: nope}"), /type: must be one of/],
    [flow(two, "triggers: [{type: schedule}]"), /exactly one of `every` and `cron`/],
    [flow(two, "triggers: [{type: schedule, every: 1d, while_waiting: skip}]"), /triggers.0.while_waiting: .*one of start/],
    [flow(two, "triggers: [{type: files, paths: [a], while_waiting: start}]"), /unknown key/],
    [flow(two, "inputs: {n: {type: number, default: x}}"), /inputs.n.default/],
    ["version: 2\nnodes:\n" + two, /version: must be 1/],
    ["- a", /must be a map/],
    ["a: [", /YAML/],
    ["a: &a [*a]", /YAML/],
  ]
  for (const [source, expected] of cases) {
    const result = parse(source)
    assert.match(errors(result).join("\n"), expected, source)
    assert.equal(result.def, undefined, source)
  }
})

test("cycles closed by a loop edge are fine, self-loops too, and unreachable nodes only warn", () => {
  ok(flow(two, "edges: [a -> b, {from: b, to: a, loop: 1}, {from: b, to: b, on: failure, loop: 1}]"))
  const result = parse(flow(two, "edges: [{from: a, to: b, on: exhausted}]"))
  assert.ok(result.def)
  assert.deepEqual(result.problems, [{ path: "nodes.b", message: "is never reached", severity: "warning", line: 4, column: 3 }])
})

test("names that exist on Object.prototype are ordinary names", () => {
  const def = ok("version: 1\ninputs: {constructor: {type: string}}\nnodes: {constructor: {type: set, values: {x: '{{ inputs.constructor }}'}}, prototype: {type: set, values: {}}}\nedges: [constructor -> prototype]")
  assert.equal(def.edges[0]!.id, "constructor->prototype")
})

test("files may not leave their directory, by path or by symlink", () => {
  const ctx = project({ "prompts/ok.md": "ok", "scripts/ok.sh": "x", "secret": "s" })
  writeFileSync(join(ctx.root, "outside.txt"), "secret")
  symlinkSync(join(ctx.root, "outside.txt"), join(ctx.root, ".flows/prompts/link.md"))
  symlinkSync(join(ctx.root, "outside.txt"), join(ctx.root, ".flows/scripts/link.sh"))
  for (const name of ["../secret", "/etc/passwd", "link.md", "missing.md", "."]) {
    const result = parseFlow(flow(`  a: {type: agent, prompt_file: "${name}"}`), "demo", ctx)
    assert.match(errors(result).join("\n"), /nodes.a.prompt_file/, name)
  }
  for (const name of ["../secret", "link.sh"]) {
    assert.match(errors(parseFlow(flow(`  a: {type: script, file: "${name}"}`), "demo", ctx)).join(), /nodes.a.file/, name)
  }
})

test("never throws on garbage", () => {
  for (const source of ["", "null", "nodes: 3", "nodes: [null, 1]", "edges: {}\nnodes: {a: null}", "version: 1\nnodes: {a: {type: agent, for_each: 3, retry: x, env: [1], output: 1, prompt: 2}}\nedges: [1, {}, 'a ->']\ninputs: {x: 1}\ntriggers: [1]\noutputs: []\ndefaults: {agent: 1}"]) {
    assert.ok(errors(parse(source)).length, source)
  }
})
