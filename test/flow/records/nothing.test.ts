import assert from "node:assert/strict"
import { test } from "node:test"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { listRecords } from "../../../src/flow/records/store.ts"
import { planImport } from "../../../src/flow/records/transfer/plan.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { createGestures } from "../../../src/flow/web/writes.ts"
import { finished, project, start } from "../run/helpers.ts"
import { project as cliProject } from "../cli/helpers.ts"

const THING = `version: 1
prefix: THG
statuses: [open, done]
fields:
  text: { type: string }
  n: { type: number }
  yes: { type: boolean }
  day: { type: string, format: date }
  pick: { type: string, enum: [a, b] }
  other: { type: link, kind: thing }
`
const EMPTY = { text: "", n: "", yes: "", day: "", pick: "", other: "" }

function things(flows: Record<string, string> = {}) {
  const p = project(flows)
  p.write(".flows/kinds/thing.yaml", THING)
  const writer = () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date("2026-03-01T10:00:00.000Z") })
  const all = () => listRecords(p.root, "thing").records
  return { ...p, writer, all }
}

test("'' is an empty field in all but a text, from a person and an import", () => {
  const p = things()
  createRecord(p.writer(), "thing", { title: "t", fields: EMPTY })
  assert.deepEqual(p.all()[0]!.fields, { text: "" })
  updateRecord(p.writer(), "thing", "THG-1", { fields: { n: 3, yes: true, day: "2026-03-01", pick: "a" } })
  assert.deepEqual(updateRecord(p.writer(), "thing", "THG-1", { fields: EMPTY }).fields, { text: "" })
  const [row] = planImport({ root: p.root, kinds: loadKinds(p.root), kind: "thing", rows: [{ row: 1, values: { title: "j", ...EMPTY } }] })
  assert.equal(row!.action, "create", row!.message)
  assert.throws(() => updateRecord(p.writer(), "thing", "THG-1", { fields: { n: "x" } }), { code: "invalid_fields" })
})

test("in a node '' from a template or written empties the field, nothing leaves it, and get with an empty id gives null", async () => {
  const flow = `version: 1
inputs: { empty: { type: string, default: "" } }
nodes:
  gone: { type: record, action: get, kind: thing, record: "" }
  keep: { type: record, action: update, kind: thing, record: THG-1, fields: { n: "{{ inputs.empty }}", pick: "", day: "{{ nodes.gone.output }}", text: "{{ inputs.empty }}" } }
  none: { type: record, action: get, kind: thing, record: "{{ inputs.empty }}" }
edges: [gone -> keep, keep -> none]
outputs: { none: nodes.none.output }
`
  const must = `version: 1\nnodes:\n  none: { type: record, action: get, kind: thing, record: "", required: true }\n`
  const p = things({ f: flow, must })
  createRecord(p.writer(), "thing", { title: "t", fields: { n: 3, pick: "a", day: "2026-03-01", text: "was" } })
  const engine = await p.engine()
  const run = await finished(engine, await start(engine, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  assert.deepEqual(run.outputs, { none: null })
  assert.deepEqual(p.all()[0]!.fields, { day: "2026-03-01", text: "" })
  const failed = await finished(engine, await start(engine, "must"))
  assert.equal(failed.nodes.none!.error?.code, "unknown_record")
})

test("a kind that does not load is named as such by a flow that uses it", () => {
  const p = things({ f: `version: 1\ninputs:\n  one: { type: string, kind: thing }\nnodes:\n  a: { type: record, action: find, kind: thing }\n` })
  p.write(".flows/kinds/thing.yaml", THING.replace("prefix: THG", "prefix: thg"))
  const said = loadFlow(p.root, loadConfig(p.root).config, "f")!.problems.map((x) => `${x.path}: ${x.message}`)
  assert.deepEqual(said.sort(), ['inputs.one.kind: kind "thing" is invalid: see openflow validate', 'nodes.a.kind: kind "thing" is invalid: see openflow validate'])
})

const PICK = `version: 1
inputs:
  thing: { type: string, kind: thing, required: true, when: "record.status == 'open'" }
nodes:
  ask:
    type: human
    prompt: Which?
    fields:
      other: { type: string, kind: thing, when: "record.status == 'open' && record.id != inputs.thing" }
    options: [{ id: ok }]
`
const PARENT = `version: 1
nodes:
  call: { type: flow, flow: pick, inputs: { thing: THG-2 } }
`

function two(p: ReturnType<typeof things>) {
  createRecord(p.writer(), "thing", { title: "open" })
  createRecord(p.writer(), "thing", { title: "done", status: "done" })
  createRecord(p.writer(), "thing", { title: "other" })
}

test("a record `when` leaves out is refused to a person who starts or answers, not to a trigger or a calling flow", async () => {
  const p = things({ pick: PICK, parent: PARENT })
  two(p)
  const engine = await p.engine()
  const refused = await engine.apply({ type: "start", flow: "pick", inputs: { thing: "THG-2" }, trigger: "manual" })
  assert.deepEqual(refused.ok ? [] : [refused.error, refused.message], ["record_not_offered", "inputs.thing: THG-2 (status done) is not one to choose here: only a thing where record.status == 'open'"])
  for (const trigger of ["webhook", "agent"] as const) assert.equal((await engine.apply({ type: "start", flow: "pick", inputs: { thing: "THG-2" }, trigger })).ok, true, trigger)
  assert.equal((await engine.apply({ type: "start", flow: "parent", inputs: {} })).ok, true)

  const id = await start(engine, "pick", { thing: "THG-1" })
  const answer = (other: string, by: string) => engine.apply({ type: "decide", run: id, node: "ask", choice: "ok", by, fields: { other } })
  for (const by of ["owner", "you"]) {
    for (const other of ["THG-2", "THG-1"]) {
      const no = await answer(other, by)
      assert.equal(no.ok ? "" : no.error, "record_not_offered", `${by} ${other}`)
    }
  }
  assert.equal((await answer("THG-3", "you")).ok, true)
})

test("the command line and the page refuse it too, also with no host", async (t) => {
  const p = cliProject(t, { pick: PICK })
  p.write(".flows/kinds/thing.yaml", THING)
  two({ ...p, writer: () => ({ root: p.root, kinds: loadKinds(p.root), by: "owner", now: new Date() }) } as unknown as ReturnType<typeof things>)
  const run = p.cli(["run", "pick", "thing=THG-2"])
  assert.equal(run.code, 1)
  assert.match(run.err, /record_not_offered: inputs\.thing: THG-2/)
  const gesture = createGestures(p.root)
  await assert.rejects(gesture({ gesture: { type: "start", flow: "pick", inputs: { thing: "THG-2" } } }), { code: "record_not_offered", status: 422 })

  const started = p.cli(["run", "pick", "thing=THG-1"])
  const id = started.out.split(/\s/)[0]!
  const decided = p.cli(["decide", id, "ask", "ok", "--field", "other=THG-2"])
  assert.equal(decided.code, 1, decided.out + decided.err)
  assert.match(decided.err, /record_not_offered: field "other": THG-2/)
  await assert.rejects(gesture({ gesture: { type: "decide", run: id, node: "ask", choice: "ok", fields: { other: "THG-2" } } }), { code: "record_not_offered" })
})
