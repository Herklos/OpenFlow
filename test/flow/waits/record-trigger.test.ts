import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, parseFlow } from "../../../src/flow/def/index.ts"
import { recordWords } from "../../../src/flow/def/auto/words.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { keepRefused, refusedStarts } from "../../../src/flow/host/triggers/refused.ts"
import { MAIN } from "../cli/helpers.ts"
import { project, run, settle, until } from "../host/helpers.ts"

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
  const [refused] = refusedStarts(p.root)
  assert.deepEqual([refused!.flow, refused!.inputs, refused!.record, refused!.why], ["b", { story: one }, one, "more than 8 triggers in a chain for the same record"])
})

const WORK = `version: 1
inputs: { story: { type: string, required: true } }
nodes:
  done: { type: record, action: update, kind: story, record: "{{ inputs.story }}", fields: { status: built } }
  next: { type: record, action: find, kind: story, where: "record.status == 'draft'", limit: 1 }
  ready: { type: record, action: update, kind: story, record: "{{ nodes.next.output[0].id }}", fields: { status: approved } }
edges:
  - done -> next
  - { from: next, to: ready, when: "output[0] != null" }
triggers:
  - { type: record, kind: story, ${APPROVED}, inputs: { story: "{{ record.id }}" } }
`

test("work that moves to another record each time goes on past eight", async (t) => {
  const p = project(t, {
    plan: `version: 1\nnodes:\n  make: { type: record, action: create, kind: story, for_each: "range(12)", fields: { title: "Story {{ item }}" } }\n  one: { type: record, action: find, kind: story, limit: 1 }\n  go: { type: record, action: update, kind: story, record: "{{ nodes.one.output[0].id }}", fields: { status: approved } }\nedges: [ make -> one, one -> go ]\n`,
    work: WORK,
  })
  p.write(".flows/kinds/story.yaml", KIND)
  const host = await p.host()
  await settle()
  await run(host, "plan")
  await until(() => p.runs("work").length === 12 && p.runs("work").every((r) => r.status === "succeeded"), 20_000)
  assert.deepEqual([...new Set(p.runs("work").map((r) => r.cause!.depth))], [1])
  assert.deepEqual(refusedStarts(p.root), [])
})

test("flows that make a new record each time stop, also when a called flow makes it", async (t) => {
  const p = project(t, {
    grow: flow("on: created", `{ type: flow, flow: maker }`),
    maker: `version: 1\nnodes:\n  a: { type: record, action: create, kind: story, fields: { title: More } }\n`,
  })
  p.write(".flows/kinds/story.yaml", KIND)
  await p.host()
  await settle()
  make(p.root)
  await until(() => refusedStarts(p.root).length === 1, 20_000)
  await settle()
  assert.equal(p.runs("grow").length, 9)
  assert.match(refusedStarts(p.root)[0]!.why, /each for a record the one before it made/)
})

test("a refused start is listed with its command until the flow is started", async (t) => {
  const turn = (from: string, to: string) => flow(`when: record.status == '${from}'`, `{ type: record, action: update, kind: story, record: "{{ inputs.story }}", fields: { status: ${to} } }`)
  const p = project(t, { a: turn("approved", "built"), b: turn("built", "approved") })
  p.write(".flows/kinds/story.yaml", KIND)
  const one = make(p.root)
  const host = await p.host()
  await settle()
  set(p.root, one, "approved")
  await until(() => refusedStarts(p.root).length === 1, 20_000)
  const cli = (...args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { cwd: p.root, encoding: "utf8" }).stdout
  for (const command of ["needs", "status"]) assert.match(cli(command), new RegExp(`b was not started for ${one} after r-.*8 triggers.*\\n  > openflow run b story=${one}\\n`), command)
  assert.equal(JSON.parse(cli("needs", "--json")).refused.length, 1)
  p.write(".flows/flows/a.yaml", turn("approved", "draft"))
  await settle()
  await run(host, "b", { story: one })
  await settle()
  assert.deepEqual(refusedStarts(p.root), [])
  assert.doesNotMatch(cli("needs"), /not started/)
})

test("a refused start that is not wanted leaves the list, from the terminal and on the page", async (t) => {
  const p = project(t, { b: flow(APPROVED) })
  const start = (at: string) => keepRefused(p.root, { flow: "b", inputs: { story: at }, why: "x", at, after: "r-1" })
  const [first, second] = [new Date(Date.now() - 2000).toISOString(), new Date(Date.now() - 1000).toISOString()]
  start(first)
  start(second)
  const web = await startFlowWeb({ root: p.root, write: true, version: "1" })
  t.after(() => web.close())
  const leave = (body: object) => fetch(`http://127.0.0.1:${web.port}/api/flow/refused/leave`, { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${web.token}`, origin: `http://127.0.0.1:${web.port}`, "content-type": "application/json" } })
  assert.equal((await leave({ flow: "b", at: first })).status, 200)
  assert.equal((await leave({ flow: "b", at: first })).status, 404)
  assert.deepEqual(refusedStarts(p.root).map((one) => one.at), [second])
  const cli = (...args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { cwd: p.root, encoding: "utf8" })
  assert.match(cli("needs").stdout, /not wanted: openflow needs --leave b/)
  assert.equal(cli("needs", "--leave", "b").stdout, "one refused start of b no longer listed\n")
  assert.equal(cli("needs", "--leave", "b").status, 1)
  assert.equal(cli("needs", "--nope").stderr.split("\n")[0], "openflow: Unknown option '--nope'")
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

test("a start whose values the flow does not take is listed too, and says which value", async (t) => {
  const p = project(t, { f: flow("on: created").replace("story: { type: string, required: true }", "story: { type: string, format: date, required: true }") })
  p.write(".flows/kinds/story.yaml", KIND)
  await p.host()
  await settle()
  const one = make(p.root)
  await until(() => refusedStarts(p.root).length === 1, 20_000)
  const [refused] = refusedStarts(p.root)
  assert.deepEqual([refused!.flow, refused!.inputs, refused!.trigger, refused!.after], ["f", { story: one }, "record", undefined])
  assert.match(refused!.why, /inputs\.story: must be a date/)
  assert.match(spawnSync(process.execPath, [MAIN, "needs"], { cwd: p.root, encoding: "utf8" }).stdout, new RegExp(`f was not started by its record trigger: .*\\n  > openflow run f story=${one}\\n`))
  assert.equal(p.runs("f").length, 0)
})
