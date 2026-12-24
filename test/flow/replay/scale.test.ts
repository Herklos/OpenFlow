import assert from "node:assert/strict"
import { test } from "node:test"
import { buildAxis } from "../../../apps/openflow/src/replay/model/axis.ts"
import { Replayer } from "../../../apps/openflow/src/replay/model/state.ts"
import { buildTimeline } from "../../../apps/openflow/src/replay/model/timeline.ts"
import { foldRun } from "../../../src/flow/run/index.ts"
import type { FlowEvent } from "../../../src/flow/types.ts"
import { agent, journal, project, start } from "./helpers.ts"

test("a journal of 5,000 events is stepped through in under 8 ms a step", async () => {
  const p = project({
    f: `
version: 1
nodes:
  build: ${agent()}
  test: ${agent()}
  review: ${agent()}
edges:
  - build -> test -> review
  - { from: review, to: build, loop: { max: 340 } }
`,
  })
  const e = await p.engine()
  const id = await start(e, "f")
  await e.idle(id)
  const events: FlowEvent[] = journal(p.root, id)
  assert.ok(events.length >= 5000, `${events.length} events`)

  let began = performance.now()
  const line = buildTimeline(events)!
  buildAxis(line)
  const built = performance.now() - began

  const replayer = new Replayer(events)
  began = performance.now()
  replayer.stateAt(events.length - 1)
  const first = performance.now() - began

  const steps = 300
  let worst = 0
  began = performance.now()
  for (let i = 0; i < steps; i++) {
    const at = (i * 2741) % events.length
    const before = performance.now()
    replayer.stateAt(at)
    worst = Math.max(worst, performance.now() - before)
  }
  const mean = (performance.now() - began) / steps
  console.log(`${events.length} events: timeline ${built.toFixed(0)} ms, checkpoints ${first.toFixed(0)} ms, step mean ${mean.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`)
  assert.ok(mean < 8, `a step took ${mean.toFixed(2)} ms`)
  assert.deepEqual(replayer.stateAt(events.length - 1), { ...foldRun(events), id })
})
