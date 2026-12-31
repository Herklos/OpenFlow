import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { testFlow, validFlows, type FlowResult } from "../../../src/flow/testing/index.ts"
import { project } from "../run/helpers.ts"

const PING = `version: 1
prefix: PING
statuses: [a, b, end]
fields: { n: { type: number } }
`
const turn = (from: string, to: string) => `version: 1
inputs: { id: { type: string, required: true } }
triggers: [ { type: record, kind: ping, when: "record.status == '${from}'", inputs: { id: "{{ record.id }}" } } ]
nodes:
  think: { type: agent, provider: fake, prompt: go, output: { type: object, required: [to], properties: { to: { type: string } } } }
  go: { type: record, action: update, kind: ping, record: "{{ inputs.id }}", fields: { status: "{{ or(nodes.think.output.to, '${to}') }}" } }
edges: [ think -> go ]
`
// Follows a run, and reads what that run has cost.
const BILL = `version: 1
inputs: { cost: { type: number, required: true } }
triggers: [ { type: flow, flow: ping, inputs: { cost: "{{ run.cost_usd }}" } } ]
nodes: { sum: { type: record, action: update, kind: ping, record: PING-1, fields: { n: "{{ inputs.cost }}" } } }
`
const LONELY = `version: 1\nnodes: { a: { type: set, values: {} } }\n`

function setup(cases: string, flows: Record<string, string> = {}) {
  const p = project({ ping: turn("a", "b"), pong: turn("b", "a"), bill: BILL, lonely: LONELY, ...flows })
  p.write(".flows/kinds/ping.yaml", PING)
  p.write(".flows/tests/ping.yaml", `version: 1\ncases:\n${cases}`)
  return (): Promise<FlowResult> => testFlow(p.root, "ping", validFlows(p.root))
}

const say = (to: string, more = "") => `{ think: { output: { to: ${to} }${more} } }`
const troubles = (result: FlowResult) => result.cases.map((one) => one.trouble ?? (one.difference ? `${one.difference.what}: expected ${JSON.stringify(one.difference.expected)}, got ${JSON.stringify(one.difference.actual)}` : ""))

describe("a case that follows one record through several flows", () => {
  test("the triggers see the day the case is set to", async () => {
    const dated = (day: string) => `version: 1
inputs: { day: { type: string, required: true } }
triggers: [ { type: record, kind: ping, when: "record.status == 'b' && today() == '${day}'", inputs: { day: "{{ today() }}" } }, { type: flow, flow: ping, when: "today() == '${day}'", inputs: { day: "{{ today() }}" } } ]
nodes: { a: { type: record, action: create, kind: ping, fields: { title: "on {{ inputs.day }}", status: end } } }
`
    const result = await setup(`
  - name: that day
    now: 2031-05-06T12:00
    records: { ping: [ { title: x } ] }
    inputs: { id: PING-1 }
    follow: [then, never]
    nodes: ${say("b")}
    expect: { runs: { then: 2, never: 0 }, records: { ping: [ { title: x }, { title: on 2031-05-06 }, { title: on 2031-05-06 } ] } }
`, { then: dated("2031-05-06"), never: dated("2031-05-07") })()
    assert.deepEqual(troubles(result), [""])
  })

  test("goes on until nothing is started any more, with steps for each run", async () => {
    const result = await setup(`
  - name: there and back, and to the end
    records: { ping: [ { title: x } ] }
    inputs: { id: PING-1 }
    follow: [pong]
    nodes: ${say("b")}
    flows: { pong: ${say("a")}, ping: ${say("end")} }
    expect: { runs: { ping: 2, pong: 1 }, records: { ping: [ { id: PING-1, status: end } ] } }
  - name: a list has the steps of one run after another
    records: { ping: [ { title: x } ] }
    inputs: { id: PING-1 }
    follow: [pong]
    nodes: ${say("b")}
    flows: { pong: [ ${say("a")}, ${say("end")} ], ping: ${say("b")} }
    expect: { runs: { ping: 2, pong: 2 }, records: { ping: [ { status: end } ] } }
  - name: without follow no trigger acts
    records: { ping: [ { title: x } ] }
    inputs: { id: PING-1 }
    nodes: ${say("b")}
    expect: { records: { ping: [ { status: b } ] } }
`)()
    assert.deepEqual(result.problems, [])
    assert.deepEqual(troubles(result), ["", "", ""])
    assert.deepEqual(result.cases.map((one) => one.path), ["ping: think -> go\npong: think -> go\nping: think -> go", "ping: think -> go\npong: think -> go\nping: think -> go\npong: think -> go", "think -> go"])
  })

  test("a person's change starts the flow, and one that starts nothing is told", async () => {
    const result = await setup(`
  - { name: made, change: { ping: { title: x, status: a } }, nodes: ${say("end")}, expect: { records: { ping: [ { status: end } ] } } }
  - { name: changed, records: { ping: [ { title: x, status: b } ] }, change: { ping: { id: PING-1, status: a } }, nodes: ${say("end")}, expect: { runs: { ping: 1 } } }
  - { name: not for it, change: { ping: { title: x, status: b } } }
  - { name: no such record, change: { ping: { id: PING-9, status: a } } }
`)()
    const [made, changed, other, missing] = troubles(result)
    assert.deepEqual([made, changed], ["", ""])
    assert.match(other!, /started no run of ping: none of its triggers was for it/)
    assert.match(missing!, /change: no record PING-9/)
  })

  test("a circle, a refused start and a later run that fails are failures nobody has to expect", async () => {
    const result = await setup(`
  - { name: circle, follow: [pong], records: { ping: [ { title: x } ] }, inputs: { id: PING-1 }, nodes: ${say("b")}, flows: { ping: ${say("b")}, pong: ${say("a")} } }
  - { name: refused, follow: [needy], records: { ping: [ { title: x } ] }, inputs: { id: PING-1 }, nodes: ${say("end")} }
  - { name: later fails, follow: [pong], records: { ping: [ { title: x } ] }, inputs: { id: PING-1 }, nodes: ${say("b")}, flows: { pong: { think: { fail: broken } } } }
  - { name: fails as expected, follow: [pong], records: { ping: [ { title: x } ] }, inputs: { id: PING-1 }, nodes: ${say("b")}, flows: { pong: { think: { fail: broken } } }, expect: { runs: { pong: [failed] } } }
  - { name: one more than expected, follow: [pong], records: { ping: [ { title: x } ] }, inputs: { id: PING-1 }, nodes: ${say("b")}, flows: { pong: ${say("end")} }, expect: { runs: { pong: 0 } } }
`, { needy: `version: 1\ninputs: { n: { type: number, required: true } }\ntriggers: [ { type: flow, flow: ping, inputs: { n: "{{ run.id }}" } } ]\nnodes: { a: { type: set, values: {} } }\n` })()
    const [circle, refused, later, expected, more] = troubles(result)
    assert.match(circle!, /more than 8 triggers in a chain for the same record/)
    assert.match(refused!, /trigger of needy: .*expected number/)
    assert.match(later!, /pong/)
    assert.equal(expected, "")
    assert.match(more!, /runs\.pong: expected \[\], got \["succeeded"\]/)
  })

  test("a step says what an agent has cost, and the flow that follows reads it", async () => {
    const result = await setup(`
  - name: cost
    follow: [bill]
    records: { ping: [ { title: x } ] }
    inputs: { id: PING-1 }
    nodes: ${say("end", ", cost_usd: 1.25")}
    expect: { runs: { bill: 1 }, records: { ping: [ { n: 1.25 } ] } }
`)()
    assert.deepEqual(result.problems, [])
    assert.deepEqual(troubles(result), [""])
  })

  test("mistakes in the file are told where they stand", async () => {
    const result = await setup(`
  - { name: a, follow: [pnog, lonely], inputs: {}, change: { pign: { status: a } }, expect: { runs: { ping: [won] } } }
  - { name: b, inputs: { id: x }, flows: { pong: ${say("a")} }, expect: { runs: { ping: 1 } } }
  - { name: c, inputs: { id: x }, follow: [pong], flows: { pong: { gone: { fail: x }, go: { output: {}, cost_usd: 1 } } } }
`)()
    const all = result.problems.map((p) => `${p.path}: ${p.message}`).join("\n")
    for (const line of [
      /cases\.0\.change: takes the place of `inputs`/,
      /cases\.0\.change\.pign: "ping" has no record trigger for this kind/,
      /cases\.0\.follow\.0: no valid flow named "pnog", did you mean "pong"\?/,
      /cases\.0\.follow\.1: "lonely" has no trigger of type flow or record/,
      /cases\.0\.expect\.runs\.ping: must be how many succeeded/,
      /cases\.1\.flows: goes with `follow`/,
      /cases\.1\.expect\.runs: goes with `follow`/,
      /cases\.2\.flows\.pong\.gone: unknown key "gone", did you mean "go"\?/,
      /cases\.2\.flows\.pong\.go\.cost_usd: goes with an agent or a called flow/,
    ]) assert.match(all, line)
  })
})
