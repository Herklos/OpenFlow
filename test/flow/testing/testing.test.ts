import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { scaffold, testFlow, validFlows, type FlowResult } from "../../../src/flow/testing/index.ts"
import { project } from "../run/helpers.ts"

const FLOW = `
version: 1
inputs: { task: { type: string, required: true } }
nodes:
  build: { type: agent, provider: fake, model: xai/grok, isolation: worktree, prompt: "{{ inputs.task }} {{ nodes.review.output.notes }}" }
  test: { type: script, worktree_of: build, run: "echo {{ nodes.build.worktree.branch }}", retry: { max: 1, delay: 1h }, timeout: 30m }
  pause: { type: wait, duration: 2d }
  review:
    type: agent
    provider: fake
    model: openai/gpt
    independent_of: build
    prompt: review
    output: { type: object, required: [verdict], properties: { verdict: { type: string, enum: [accept, reject] } } }
  ask: { type: human, prompt: "ok?", options: [merge, drop] }
edges:
  - build -> test -> pause -> review
  - { from: review, to: build, when: "output.verdict == 'reject'", loop: { max: 3 } }
  - { from: review, to: ask, when: "output.verdict == 'accept'" }
`

const FAMILIES = "families: [ { contains: grok, family: xai }, { contains: gpt, family: openai } ]"

const cases = (body: string) => `version: 1\ncases:\n${body}`

function setup(tests: string, flow = FLOW, flows: Record<string, string> = {}) {
  const p = project({ f: flow, ...flows }, FAMILIES)
  p.write(".flows/tests/f.yaml", tests)
  const run = (only?: string): Promise<FlowResult> => testFlow(p.root, "f", validFlows(p.root), only)
  return { ...p, run }
}

/** Every file under `dir` and its content. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    out[path] = entry.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "dir"
  }
  return out
}

const messages = (result: FlowResult) => result.problems.map((p) => `${p.path}: ${p.message}`).join("\n")

describe("openflow test", () => {
  test("visits, retries, waits and people, in no time and writing nothing", async () => {
    const p = setup(cases(`
  - name: a rejection goes back
    inputs: { task: x }
    nodes:
      review: [ { output: { verdict: reject } }, { output: { verdict: accept } } ]
    expect:
      visits: { build: 2, test: 2, review: 2 }
      path: [build, test, pause, review, build, ask]
  - name: a failing script is retried after an hour, then fails the run
    inputs: { task: x }
    nodes: { test: { fail: broken, code: 3 } }
    expect: { status: failed, visits: { test: 1 }, skipped: [ask] }
`))
    const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root, encoding: "utf8" })
    git("init", "-q")
    // A new git tidies up in the background after a commit, and its lock would come and go among the files.
    git("config", "maintenance.auto", "false")
    git("add", "-A")
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start")
    const before = snapshot(p.root)
    const started = Date.now()
    const result = await p.run()
    assert.deepEqual(result.cases.map((c) => [c.ok, c.trouble, c.difference]), [[true, undefined, undefined], [true, undefined, undefined]])
    assert.ok(Date.now() - started < 20_000)
    assert.deepEqual(snapshot(p.root), before)
    assert.equal(git("worktree", "list").trim().split("\n").length, 1)
  })

  test("a failed case gives the path and the first difference", async () => {
    const p = setup(cases(`
  - name: wrong
    inputs: { task: x }
    expect: { visits: { build: 2 } }
  - name: order
    inputs: { task: x }
    expect: { path: [review, test] }
`))
    const [first, second] = (await p.run()).cases
    assert.deepEqual(first!.difference, { what: "visits.build", expected: 2, actual: 1 })
    assert.equal(first!.path, "build -> test -> pause -> review -> ask")
    assert.equal(second!.difference!.actual, "test only started earlier")
    assert.equal((await p.run("order")).cases.length, 1)
  })

  test("mistakes in the test file are named, with hints", async () => {
    const p = setup(cases(`
  - name: m
    input: { task: x }
    nodes:
      reveiw: { output: {} }
      review: { output: { verdict: maybe } }
      ask: { choice: merg }
      pause: { output: 1 }
      build: { outptu: x }
    expect: { visit: { build: 1 }, path: [biuld] }
`))
    const text = messages(await p.run())
    for (const part of [
      'did you mean "inputs"', 'did you mean "review"', "does not fit the output schema", "choose one of merge, drop",
      "a wait node cannot take", 'did you mean "output"', 'did you mean "visits"', 'did you mean "build"', "inputs.task: is required",
    ]) assert.ok(text.includes(part), `${part}\n${text}`)
  })

  test("a loop that never leaves ends with a message", async () => {
    const p = setup(cases(`
  - name: forever
    nodes: { b: { fail: no } }
`), `
version: 1
nodes:
  a: { type: script, run: "true" }
  b: { type: script, run: "true" }
edges:
  - a -> b
  - { from: b, to: a, on: failure, loop: { max: 100000 } }
`)
    assert.match((await p.run()).cases[0]!.trouble!, /did not end after 300 node starts/)
  })

  test("independence is checked, and a broken template fails the case even when an edge handles it", async () => {
    const same = setup(cases(`
  - name: s
    inputs: { task: x }
    expect: { status: failed }
`), FLOW.replace("openai/gpt", "xai/grok-mini"))
    const refused = (await same.run()).cases[0]!
    assert.equal(refused.ok, true)
    assert.equal(refused.path, "build -> test -> pause -> review")

    const broken = setup(cases("  - name: b\n"), `
version: 1
nodes:
  a: { type: flow, flow: child, inputs: { n: "{{ 'many' }}" } }
  b: { type: set, values: { x: 1 } }
edges:
  - { from: a, to: b, on: always }
`, { child: `
version: 1
inputs: { n: { type: number } }
nodes:
  c: { type: set, values: { y: 1 } }
` })
    assert.match((await broken.run()).cases[0]!.trouble!, /"a" is broken/)
  })

  test("run: true runs a script in a scratch copy, a subflow runs under its own steps", async () => {
    const p = setup(cases(`
  - name: real
    nodes:
      make: { run: true }
      sub: { run: true }
      sub.pick: { choice: b }
    expect:
      outputs: { made: "data", picked: b }
`), `
version: 1
nodes:
  make: { type: script, run: "cat data.txt; echo changed > data.txt", sandbox: false }
  sub: { type: flow, flow: child }
edges:
  - make -> sub
outputs:
  made: "trim(nodes.make.output.stdout)"
  picked: nodes.sub.output.choice
`, { child: `
version: 1
nodes:
  pick: { type: human, prompt: which, options: [a, b] }
outputs: { choice: nodes.pick.output.choice }
` })
    p.write("data.txt", "data\n")
    const result = await p.run()
    assert.equal(messages(result), "")
    assert.deepEqual([result.cases[0]!.ok, result.cases[0]!.difference, result.cases[0]!.trouble], [true, undefined, undefined])
    assert.equal(readFileSync(join(p.root, "data.txt"), "utf8"), "data\n")
    assert.throws(() => statSync(join(p.root, ".flows/runs")))
  })

  test("coverage names what no case took, and --init writes a file that passes", async () => {
    const p = setup(cases("  - name: plain\n    inputs: { task: x }\n"))
    const result = await p.run()
    assert.deepEqual(result.coverage!.nodes, [])
    assert.deepEqual(result.coverage!.edges, ["review -> build (loop)"])
    p.write(".flows/tests/f.yaml", await scaffold(p.root, "f", validFlows(p.root)))
    const again = await p.run()
    assert.equal(messages(again), "")
    assert.equal(again.cases[0]!.ok, true)
  })
})
