import assert from "node:assert/strict"
import { test } from "node:test"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import { project } from "../run/helpers.ts"

const FLOW = `
version: 1
nodes:
  day: { type: set, values: { today: "{{ today() }}" } }
  later: { type: wait, until: "{{ add_days(today(), 30) }}" }
  ask: { type: human, prompt: ok, due: 2d, remind: 1d, on_due: reject }
  end: { type: set, values: { day: "{{ nodes.day.output.today }}", choice: "{{ nodes.ask.output.choice }}", by: "{{ nodes.ask.output.by }}" } }
edges: [ day -> later -> ask -> end ]
`

test("a case sets the clock, and only a due step lets a date pass", async () => {
  const p = project({ f: FLOW })
  p.write(".flows/tests/f.yaml", `version: 1
cases:
  - name: answered in time
    now: 2027-05-04T12:00
    expect: { outputs: { end: { day: "2027-05-04", choice: approve, by: owner } } }
  - name: nobody answers
    now: 2027-05-04
    nodes: { ask: { due: true } }
    expect: { outputs: { end: { day: "2027-05-04", choice: reject, by: due } } }
`)
  const result = await testFlow(p.root, "f", validFlows(p.root))
  assert.deepEqual(result.problems, [])
  assert.deepEqual(result.cases.map((c) => [c.ok, c.trouble, c.difference]), [[true, undefined, undefined], [true, undefined, undefined]])
})

test("due and remind take a template that gives a duration", async () => {
  const { asked } = await import("../../../src/flow/run/state/due.ts")
  const got = asked({ due: "{{ inputs.d }}", remind: "{{ inputs.r }}" }, { inputs: { d: "2d", r: " 4h " }, nodes: {}, run: {} } as never, "2027-05-04T12:00:00.000Z")
  assert.deepEqual(got, { due: "2027-05-06T12:00:00.000Z", remind: "2027-05-04T16:00:00.000Z" })
})
