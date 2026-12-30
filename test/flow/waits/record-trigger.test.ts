import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, parseFlow } from "../../../src/flow/def/index.ts"
import { recordWords } from "../../../src/flow/def/auto/words.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { project, settle, until } from "../host/helpers.ts"

const KIND = `version: 1
prefix: ST
statuses: [draft, approved, built]
fields: { n: { type: number } }
`
const writer = (root: string) => ({ root, kinds: loadKinds(root), by: "me", now: new Date() })
const make = (root: string, status = "draft") => createRecord(writer(root), "story", { title: "A story", status }).id
const set = (root: string, id: string, status: string, n = 0) => updateRecord(writer(root), "story", id, { status, fields: { n } })
const flow = (trigger: string, node = `{ type: set, values: { x: "{{ inputs.story }}" } }`) => `version: 1
inputs: { story: { type: string, required: true } }
nodes: { a: ${node} }
triggers:
  - { type: record, kind: story, ${trigger}, inputs: { story: "{{ record.id }}" } }
`
const APPROVED = `when: record.status == 'approved'`

test("a flow starts each time a record comes to fit, once, also over a restart", async (t) => {
  const p = project(t, { f: flow(APPROVED) })
  p.write(".flows/kinds/story.yaml", KIND)
  make(p.root, "approved")
  const one = make(p.root)
  const host = await p.host()
  await settle()
  assert.equal(p.runs("f").length, 0, "what fitted before the trigger was seen starts nothing")
  set(p.root, one, "approved")
  await until(() => p.runs("f")[0]?.status === "succeeded")
  assert.deepEqual([p.runs("f")[0]!.inputs, p.runs("f")[0]!.trigger], [{ story: one }, "record"])
  set(p.root, one, "approved", 5)
  await settle()
  assert.equal(p.runs("f").length, 1, "it still fits: nothing new")
  await host.close()
  set(p.root, one, "draft")
  const other = await p.host()
  await settle()
  await other.close()
  set(p.root, one, "approved")
  const born = make(p.root, "approved")
  await p.host()
  await until(() => p.runs("f").length === 3)
  await settle()
  assert.deepEqual(p.runs("f").map((r) => r.inputs.story).sort(), [one, one, born].sort())
})

test("created and changed; a flow is not started by what it writes itself", async (t) => {
  const p = project(t, {
    made: flow("on: created"),
    moved: flow("on: changed", `{ type: record, action: update, kind: story, record: "{{ inputs.story }}", fields: { n: "{{ 1 }}" } }`),
  })
  p.write(".flows/kinds/story.yaml", KIND)
  const one = make(p.root)
  await p.host()
  await settle()
  set(p.root, one, "built")
  await until(() => p.runs("moved")[0]?.status === "succeeded")
  await settle()
  assert.deepEqual([p.runs("made").length, p.runs("moved").length], [0, 1])
  make(p.root)
  await until(() => p.runs("made").length === 1)
  rmSync(join(p.root, ".flows/records/story", `${one}.md`))
  await settle()
  assert.equal(p.runs("made").length, 1)
})

test("two flows that set each other off stop after a chain of eight", async (t) => {
  const turn = (from: string, to: string) => flow(`when: record.status == '${from}'`, `{ type: record, action: update, kind: story, record: "{{ inputs.story }}", fields: { status: ${to} } }`)
  const p = project(t, { a: turn("approved", "built"), b: turn("built", "approved") })
  p.write(".flows/kinds/story.yaml", KIND)
  const one = make(p.root)
  await p.host()
  await settle()
  set(p.root, one, "approved")
  await until(() => p.logs.some((line) => /more than 8 triggers in a chain/.test(line)), 20_000)
  await settle()
  assert.equal(p.runs("a").length + p.runs("b").length, 9)
  assert.equal(p.runs("a").at(-1)!.cause!.depth, 8)
})

test("mistakes are found, and it is said in words", async (t) => {
  const p = project(t, {})
  p.write(".flows/kinds/story.yaml", KIND)
  const { config } = loadConfig(p.root)
  const problems = (trigger: string) => parseFlow(flow(trigger), "f", { root: p.root, config } as never).problems.filter((x) => x.severity === "error").map((x) => x.message).join("\n")
  assert.equal(problems(APPROVED), "")
  assert.match(problems("on: becomes"), /becomes needs `when`/)
  assert.match(problems("when: record.stat == 1"), /no field "stat"/)
  assert.match(problems("when: inputs.x == 1"), /unknown name "inputs"/)
  assert.match(problems("on: deleted"), /becomes, created, changed/)
  assert.equal(recordWords({ kind: "story", when: "record.status == 'approved'" }), "once a story has record.status == 'approved'")
  assert.equal(recordWords({ kind: "story", on: "changed" }), "for each story changed")
})
