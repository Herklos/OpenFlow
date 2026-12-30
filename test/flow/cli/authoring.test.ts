import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { readEvents, readRun } from "../../../src/flow/run/index.ts"
import { ASK, project } from "./helpers.ts"

const REVIEW = `version: 1
inputs:
  issue: { type: string, required: true, description: What is broken }
  rounds: { type: number, default: 3 }
nodes:
  review:
    type: agent
    prompt: "Look at {{ inputs.issue }}"
    output: { type: object, required: [verdict], properties: { verdict: { type: string } } }
  ask: { type: human, prompt: "First line\\nsecond {{ nodes.review.output.verdict }}" }
edges:
  - review -> ask
`

const runIdOf = (out: string) => /^(r-\S+)/m.exec(out)![1]!

test("with no host, decide carries the run on and exits like run", (t) => {
  const p = project(t, { ask: ASK })
  const first = p.cli(["run", "ask", "who=ada"])
  assert.equal(first.code, 3, first.err)
  assert.match(first.out, /decide with: openflow decide r-\S+ ask approve +# or reject/)
  const id = runIdOf(first.out)
  const done = p.cli(["decide", "last", "ask", "approve", "--field", "count=3"])
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, /ask decided: approve[\s\S]*run succeeded[\s\S]*"count": 3/)
  assert.doesNotMatch(done.out, /hello started/)
  assert.equal(readRun(p.root, id)!.status, "succeeded")
  assert.equal(readFileSync(join(p.root, ".flows", ".lock"), "utf8"), "")
})

test("with no host, pause and cancel apply, resume and retry carry on, and other runs are left alone", (t) => {
  const p = project(t, { ask: ASK })
  const other = runIdOf(p.cli(["run", "ask"]).out)
  const id = runIdOf(p.cli(["run", "ask"]).out)
  const before = readEvents(p.root, other).length

  const early = p.cli(["resume", id])
  assert.equal(early.code, 1)
  assert.match(early.err, /is not paused \(it is waiting\)/)
  const unended = p.cli(["retry", id])
  assert.equal(unended.code, 1)
  assert.match(unended.err, /has not ended/)

  const paused = p.cli(["pause", id])
  assert.equal(paused.code, 0, paused.err)
  assert.equal(readRun(p.root, id)!.status, "paused")
  const resumed = p.cli(["resume", id])
  assert.equal(resumed.code, 3, resumed.err)
  assert.equal(p.cli(["cancel", id, "--note", "enough"]).code, 0)
  assert.equal(readRun(p.root, id)!.status, "cancelled")
  assert.match(p.cli(["cancel", id]).err, /has finished/)
  const again = p.cli(["retry", id])
  assert.equal(again.code, 3, again.err)
  assert.doesNotMatch(again.err, /has changed/)
  assert.equal(readRun(p.root, id)!.status, "waiting")
  p.cli(["cancel", id])
  p.write(".flows/flows/ask.yaml", ASK.replace("hello {{", "good day {{"))
  assert.match(p.cli(["retry", id]).err, /ask has changed since .* goes on with the flow, the prompts and the models as they were then/)
  assert.equal(readEvents(p.root, other).length, before)
  assert.equal(p.cli(["pause", id, "--detach"]).code, 2)
})

test("inputs as name=value, the usage of a flow, and suggestions", (t) => {
  const p = project(t, { review: REVIEW })
  const missing = p.cli(["run", "review"])
  assert.equal(missing.code, 1)
  assert.match(missing.err, /inputs\.issue: is required\nusage: openflow run review issue=<string> \[rounds=<number>\]\n +issue +string, required +What is broken/)
  assert.equal(p.cli(["run", "review", "issue=crash"]).code, 3)
  assert.match(p.cli(["run", "reveiw"]).err, /no flow reveiw, did you mean "review"\?/)
  assert.match(p.cli(["run", "zzzz"]).err, /no flow zzzz: openflow list shows them/)
  assert.match(p.cli(["show", "reviw"]).err, /did you mean "review"/)
  assert.match(p.cli(["statsu"]).err, /unknown command: statsu, did you mean "status"\?/)
  const help = p.cli(["decide", "--help"])
  assert.match(help.out, /^usage: openflow decide <run> \[node\] <choice>/)
  assert.doesNotMatch(help.out, /openflow up/)
})

test("a misspelled name is met with the right one, where it is run and where it is written", (t) => {
  const p = project(t, { review: REVIEW })
  assert.match(p.cli(["run", "review", "isue=crash"]).err, /inputs\.isue: unknown input, did you mean "issue"\?/)
  p.write(".flows/flows/slip.yaml", `version: 1
inputs: { amount: { type: number } }
nodes:
  first: { type: set, values: { x: "{{ inputs.amuont }}" } }
  second: { type: set, values: { x: "{{ nodes.frist.output.x }}" } }
  third: { type: flow, flow: review, inputs: { issue: x, rouns: 2 } }
edges: [first -> secnd]
`)
  const said = p.cli(["validate", "slip"]).out
  for (const line of [/unknown input "amuont", did you mean "amount"\?/, /unknown node "frist", did you mean "first"\?/, /has no input "rouns", did you mean "rounds"\?/, /unknown node "secnd", did you mean "second"\?/]) assert.match(said, line)
})

test("status without a run says how the project stands, runs takes a limit, and show knows a run from a flow", (t) => {
  const p = project(t, { review: REVIEW, many: `version: 1\nnodes:\n  each: { type: flow, flow: one, for_each: { items: "range(5)" } }\n`, one: "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n" })
  assert.equal(p.cli(["status"]).out, "host: not running\nno runs yet: openflow list shows the flows\n")
  const many = runIdOf(p.cli(["run", "many"]).out)
  const waiting = runIdOf(p.cli(["run", "review", "issue=crash"]).out)
  const status = p.cli(["status"])
  assert.equal(status.code, 0)
  assert.match(status.out, /^host: not running, so nothing moves: openflow up starts it\nneeds you:\n/)
  assert.match(status.out, new RegExp(`needs you:\\n {2}${waiting} {2}review {2}ask: First line\\nopen:\\n {2}${waiting} {2}waiting .*\\nended last:\\n {2}${many} {2}succeeded {2}many .* ago\\nnext:\\n {2}openflow needs`))
  const json = JSON.parse(p.cli(["status", "--json"]).out)
  assert.deepEqual([json.host.running, json.open.map((r: { id: string }) => r.id), json.needs.length, json.ended.map((r: { id: string }) => r.id), json.total], [false, [waiting], 1, [many], 2])

  assert.equal(p.cli(["runs"]).out.trim().split("\n").length, 7)
  assert.equal(p.cli(["runs", "--limit", "2"]).out.trim().split("\n").length, 2)
  assert.equal(JSON.parse(p.cli(["runs", "--limit", "1", "--json"]).out).runs.length, 1)
  assert.match(p.cli(["runs", "--limit", "few"]).err, /--limit takes a number/)
  // A list that called many runs names a few on its line.
  assert.match(p.cli(["status", many]).out, /5\/5 items {2}runs r-\S+ r-\S+ r-\S+ and 2 more \(--json has them all\)/)
  assert.match(p.cli(["show", many]).err, new RegExp(`${many} is a run, not a flow: openflow status ${many}`))
})

test("status shows a few lines of what a step printed, and all of the outputs a flow names", (t) => {
  const p = project(t, { loud: 'version: 1\nnodes:\n  a: { type: set, values: { list: "{{ range(4000) }}" } }\n', named: 'version: 1\nnodes:\n  a: { type: set, values: { list: "{{ range(400) }}" } }\noutputs: { all: "{{ nodes.a.output.list }}" }\n' })
  const loud = p.cli(["status", runIdOf(p.cli(["run", "loud"]).out)]).out
  assert.match(loud, /outputs:\n {2}a: \{"list":\[0,1,2/)
  assert.ok(loud.length < 1_000, `${loud.length} characters`)
  assert.match(p.cli(["status", runIdOf(p.cli(["run", "named"]).out)]).out, /outputs: \{[\s\S]*399\n/)
})

test("the model a mock stands in for is not shown as the one that answered", (t) => {
  const p = project(t, { f: "version: 1\nnodes:\n  a: { type: agent, provider: mock, model: acme/large, prompt: hi }\n" })
  const id = runIdOf(p.cli(["run", "f"]).out)
  assert.match(p.cli(["status", id]).out, /a +succeeded .*mock, asked as acme\/large/)
})

test("runs are named by prefix, suffix or last, and status, needs and log say more", (t) => {
  const p = project(t, { review: REVIEW })
  const id = runIdOf(p.cli(["run", "review", "issue=crash"]).out)
  const status = p.cli(["status", id.slice(-4)])
  assert.match(status.out, /review +succeeded +\d+(\.\d)?m?s/)
  assert.match(status.out, new RegExp(`next:\\n {2}openflow decide ${id} ask approve`))
  assert.match(p.cli(["status", id.slice(0, -2)]).out, new RegExp(`^${id}`))
  p.cli(["run", "review", "issue=other"])
  assert.match(p.cli(["status", "r-"]).err, /names 2 runs/)
  assert.match(p.cli(["status", "zzzz"]).err, /no run zzzz/)
  assert.match(p.cli(["needs"]).out, /\n {2}First line\n {2}second mock\n/)
  assert.match(p.cli(["log", id, "review", "--prompt"]).out, /Look at crash/)
  assert.match(p.cli(["log", id, "review", "--output", "--visit", "1"]).out, /"verdict": "mock"/)
  assert.match(p.cli(["log", id, "review", "--visit", "2"]).err, /has 1 visit/)
  assert.match(p.cli(["list"]).out, /requires: issue +last: r-\S+ waiting/)
})

test("list shows triggers, show prints Mermaid, new writes a flow that runs", (t) => {
  const p = project(t, { nightly: "version: 1\ntriggers: [{ type: schedule, every: 1d }]\nnodes:\n  end: { type: set, values: {} }\n  b: { type: set, values: {} }\nedges:\n  - { from: end, to: b, when: \"run.id != 'x'\" }\n" })
  assert.match(p.cli(["list"]).out, /triggers: every 1d/)
  const chart = p.cli(["show", "nightly", "--mermaid"])
  assert.match(chart.out, /^flowchart TD\n {2}n_end\["end<br\/>set"\]/)
  assert.match(chart.out, /n_end -->\|"when run\.id != 'x'"\| n_b/)

  assert.equal(p.cli(["new", "mine"]).code, 0)
  assert.equal(p.cli(["validate", "mine"]).out, "mine: ok\n")
  const ran = p.cli(["run", "mine"])
  assert.equal(ran.code, 0, ran.err + ran.out)
  assert.match(p.cli(["new", "mine"]).err, /already exists/)
  assert.equal(p.cli(["new", "copy", "--from", "nightly"]).code, 0)
  assert.match(readFileSync(join(p.root, ".flows/flows/copy.yaml"), "utf8"), /every: 1d/)
  assert.match(p.cli(["new", "x", "--from", "nightli"]).err, /did you mean "nightly"/)
  assert.equal(p.cli(["new", "--kind", "invoice"]).code, 0)
  assert.match(p.cli(["new", "--kind", "inventory"]).out, /created/)
  assert.match(readFileSync(join(p.root, ".flows/kinds/inventory.yaml"), "utf8"), /prefix: INVE\n/)
  assert.equal(p.cli(["validate"]).code, 0)
  assert.match(p.cli(["record", "new", "invoice", "title=Paper"]).out, /INV-1/)
  assert.match(p.cli(["new", "--kind", "invoice"]).err, /already exists/)
})

test("validate prints file, line and column", (t) => {
  const p = project(t, { bad: "nodes:\n  a:\n    type: agent\n    promt: hi\n", syntax: "version: 1\nnodes: [\n" })
  const out = p.cli(["validate"]).out
  assert.match(out, /\.flows\/flows\/bad\.yaml:1:1: error: version: add "version: 1"/)
  assert.match(out, /bad\.yaml:4:5: error: nodes\.a\.promt: unknown key "promt", did you mean "prompt"\?/)
  assert.match(out, /syntax\.yaml:\d+:\d+: error: YAML: /)
})

test("a question inside a subflow is offered and answered from the parent", (t) => {
  const p = project(t, { ask: ASK, outer: "version: 1\nnodes:\n  call: { type: flow, flow: ask }\n" })
  const id = runIdOf(p.cli(["run", "outer"]).out)
  const command = /openflow decide (r-\S+) ask approve/.exec(p.cli(["status", id]).out)!
  assert.notEqual(command[1], id)
  const done = p.cli(["decide", "last", "approve"])
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, new RegExp(`${command[1]} ask: approve`))
  assert.equal(readRun(p.root, id)!.status, "succeeded")

  const again = runIdOf(p.cli(["run", "outer"]).out)
  assert.equal(p.cli(["decide", again, "ask", "approve"]).code, 0, "the node of a subflow is found from the parent")
  assert.match(p.cli(["decide", again, "approve"]).err, /nothing in r-\S+ waits for a decision/)
})

test("schedules read as they are written, and a part of a flow name is enough to be offered it", (t) => {
  const p = project(t, { "ticket-triage": "version: 1\ntriggers: [{ type: schedule, every: 1d }]\nnodes:\n  a: { type: set, values: {} }\n" })
  assert.match(p.cli(["list"]).out, /every 1d$/m)
  assert.match(p.cli(["show", "triage"]).err, /did you mean "ticket-triage"\?/)
})

test("a node with nothing to do is printed as started before it succeeded", (t) => {
  const p = project(t, { none: "version: 1\nnodes:\n  a: { type: set, values: {} }\n  b: { type: set, for_each: '[]', values: {} }\nedges: [ a -> b ]\n" })
  assert.match(p.cli(["run", "none"]).out, /a started\n {2}a succeeded\n {2}b started\n {2}b succeeded/)
})
