import { splitList } from "../../../apps/openflow/src/edit/model/text.ts"
import { FUNCTIONS } from "../../../apps/openflow/src/edit/model/steps.ts"
import { ARITY } from "../../../src/flow/def/functions/arity.ts"
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadConfig, parseFlow } from "../../../src/flow/def/index.ts"
import { references } from "../../../apps/openflow/src/edit/model/available.ts"
import { read } from "../../../apps/openflow/src/edit/model/doc.ts"
import { setField } from "../../../apps/openflow/src/edit/model/fields.ts"
import { modelOf } from "../../../apps/openflow/src/edit/model/graph.ts"
import { KINDS, newFlow } from "../../../apps/openflow/src/edit/model/kinds.ts"
import { addNode, renameNode } from "../../../apps/openflow/src/edit/model/nodes.ts"
import { bodyValue, codes, typed, unapproved, unused, writes } from "../../../apps/openflow/src/edit/model/steps.ts"
import { autoText, dueAt, dueInfo, sortNeeds } from "../../../apps/openflow/src/screens/model/due.ts"
import { fileAddress, filesOf, previewType, sizeText } from "../../../apps/openflow/src/screens/model/files.ts"
import type { NeedItem } from "../../../src/flow/web/contract.ts"
import type { HumanRequest, RunState } from "../../../src/flow/types.ts"

const flow = `version: 1
nodes:
  fetch: { type: http, method: GET, url: "https://example.com/a", output: { type: object, properties: { total: { type: number } } } }
  check: { type: human, prompt: ok, assignee: Ana, due: 2d }
  send: { type: http, method: POST, url: "https://example.com/b" }
  note: { type: record, action: get, kind: invoice, record: INV-1 }
  keep: { type: set, values: { seen: "1" }, save: [seen] }
  later: { type: wait, until: "2027-01-01" }
edges:
  - fetch -> check -> send
  - fetch -> note
`

test("every kind of step in three groups, each drawable and added to a file", () => {
  assert.equal(KINDS.length, 12)
  assert.deepEqual([...new Set(KINDS.map((k) => k.group))], ["People and AI", "Work", "Data and flow"])
  for (const kind of KINDS) {
    const added = addNode(newFlow("x"), kind.type)
    assert.equal(modelOf(added.source, "x")!.def.nodes[0]!.type, kind.type)
  }
})

test("the older kinds still parse as they are added", () => {
  const root = mkdtempSync(join(tmpdir(), "flow-steps-"))
  mkdirSync(join(root, ".flows"), { recursive: true })
  const config = loadConfig(root).config
  for (const type of ["script", "human", "set", "wait", "file"] as const) {
    const errors = parseFlow(addNode(newFlow("x"), type).source, "x", { root, config }).problems.filter((p) => p.severity === "error")
    assert.deepEqual(errors, [], type)
  }
})

test("the model keeps the newer keys and offers their outputs", () => {
  const model = modelOf(flow, "x")!
  const node = (id: string) => model.def.nodes.find((n) => n.id === id)!
  const check = node("check")
  assert.ok(check.type === "human" && check.assignee === "Ana" && check.due === "2d")
  const later = node("later")
  assert.ok(later.type === "wait" && later.until === "2027-01-01")
  assert.equal(node("note").id, "note")
  const values = references(model, "send").map((r) => r.value)
  for (const value of ["nodes.fetch.output.status", "nodes.fetch.output.headers", "nodes.fetch.output.body", "nodes.fetch.output.body.total", "nodes.note.output.title", "state.seen"]) assert.ok(values.includes(value), value)
})

test("a write without a person on every way to it is told apart", () => {
  const def = modelOf(flow, "x")!.def
  assert.equal(unapproved(def, "send"), false)
  assert.equal(unapproved(def, "note"), true)
  assert.equal(unapproved(modelOf(`${flow}  - fetch -> send\n`, "x")!.def, "send"), true)
  assert.ok(writes({ type: "http", method: "PATCH" }) && !writes({ type: "http", method: "GET" }))
  assert.ok(writes({ type: "tool" }) && writes({ type: "tool", effect: "write" }, "read"))
  assert.ok(!writes({ type: "tool" }, "read") && !writes({ type: "tool", effect: "read" }))
})

test("typed text keeps the type it is asked for, and templates stay text", () => {
  assert.equal(typed("12", "number"), 12)
  assert.equal(typed("12", "string"), "12")
  assert.equal(typed("{{ item.n }}", "number"), "{{ item.n }}")
  assert.equal(typed("true", "boolean"), true)
  assert.deepEqual(typed('["a"]', "array"), ["a"])
  assert.equal(typed("", "number"), undefined)
  assert.deepEqual(bodyValue("a: 1\nb: two"), { a: 1, b: "two" })
  assert.equal(bodyValue("{{ nodes.a.output }}"), "{{ nodes.a.output }}")
  assert.equal(bodyValue("hello there"), "hello there")
  assert.deepEqual(codes("200, 404, x, 9"), [200, 404])
  assert.deepEqual(unused("delete"), ["fields", "body", "key", "text", "where", "sort", "limit"])
})

test("renaming a step leaves the record it names and follows references", () => {
  const source = flow.replace("url: \"https://example.com/b\"", "url: \"https://example.com/{{ nodes.fetch.output.status }}\"")
  const next = read(renameNode(source, "fetch", "load"))!.nodes as Record<string, { url?: string; record?: string }>
  assert.match(next.send!.url!, /nodes\.load\.output/)
  assert.equal((read(renameNode(source, "note", "get"))!.nodes as typeof next).get!.record, "INV-1")
})

test("an emptied argument list goes away", () => {
  const source = "version: 1\nnodes:\n  t:\n    type: tool\n    arguments:\n      a: 1\n"
  assert.ok(!setField(source, { kind: "node", id: "t" }, ["arguments", "a"], undefined).includes("arguments"))
})

const request = (more: Partial<HumanRequest>): HumanRequest => ({ prompt: "p", options: [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }, { id: "hold", label: "Hold it" }], fields: {}, since: new Date(2026, 11, 20, 9).toISOString(), kind: "human", ...more })
const now = new Date(2026, 11, 24, 12).getTime()

test("due dates are said in days, and late ones by how much", () => {
  assert.equal(dueInfo(request({ due: "2026-12-24" }), now)!.text, "Due today")
  assert.equal(dueInfo(request({ due: "2026-12-25" }), now)!.text, "Due tomorrow")
  assert.equal(dueInfo(request({ due: "2026-12-27" }), now)!.text, "Due in 3 days")
  assert.equal(dueInfo(request({ due: "2027-02-01" }), now)!.text, "Due 1 Feb 2027")
  assert.deepEqual([dueInfo(request({ due: "2026-12-22" }), now)!.text, dueInfo(request({ due: "2026-12-22" }), now)!.late], ["Late by 1 day", true])
  assert.equal(dueInfo(request({ due: "2d" }), now)!.text, "Late by 2 days")
  assert.equal(dueAt(request({ due: "soon" })), undefined)
  assert.equal(dueInfo(request({}), now), undefined)
})

test("what happens by itself is said with its date", () => {
  assert.equal(autoText(request({ due: "2026-12-28", on_due: "reject" }), now), "Rejects on its own on 28 Dec")
  assert.equal(autoText(request({ due: "2026-12-28", on_due: "hold" }), now), "Chooses “Hold it” on its own on 28 Dec")
  assert.equal(autoText(request({ due: "2026-12-28" }), now), undefined)
})

test("late first, then by due date, then by age", () => {
  const need = (node: string, more: Partial<HumanRequest>): NeedItem => ({ run: "r", flow: "f", node, request: request(more) })
  const order = sortNeeds([
    need("old", { since: "2026-12-01T00:00:00Z" }),
    need("new", { since: "2026-12-23T00:00:00Z" }),
    need("soon", { due: "2026-12-25" }),
    need("late", { due: "2026-12-23" }),
    need("later", { due: "2026-12-30" }),
  ], now).map((n) => n.node)
  assert.deepEqual(order, ["late", "soon", "later", "old", "new"])
})

test("files have one safe address, and only pictures are drawn", () => {
  assert.equal(fileAddress("r 1", "files/make/a b.png"), "/runs/r%201/files/make/a%20b.png")
  assert.equal(fileAddress("r", "files/../secrets"), undefined)
  assert.equal(fileAddress("r", "files/a//b"), undefined)
  assert.equal(previewType({ type: "image/PNG" }), "image/png")
  for (const type of ["image/svg+xml", "text/html", "application/pdf"]) assert.equal(previewType({ type }), undefined)
  assert.deepEqual([sizeText(12), sizeText(12_400), sizeText(2_500_000)], ["12 B", "12 KB", "2.5 MB"])
  const run = { nodes: { make: { id: "make", artifacts: [{ name: "a", path: "files/make/a", size: 1, type: "text/plain", visit: 1 }] }, other: { id: "other" } } } as unknown as RunState
  assert.deepEqual([filesOf(run).length, filesOf(run)[0]!.node, filesOf(run, "other").length], [1, "make", 0])
})

test("every function offered in the editor exists and takes that many values", () => {
  for (const call of FUNCTIONS) {
    const [, name, args] = /^(\w+)\((.*)\)$/.exec(call)!
    const [least, most] = ARITY[name!]!
    const given = args ? args.split(",").length : 0
    assert.ok(given >= least && given <= most, call)
  }
})

test("a comma inside an expression or a pattern does not end an entry", () => {
  assert.deepEqual(splitList(" a.pdf, {{ or(inputs.a, 'b') }} ,out/{x,y}.png,, "), ["a.pdf", "{{ or(inputs.a, 'b') }}", "out/{x,y}.png"])
  assert.deepEqual(splitList("{{ first(a, b"), ["{{ first(a", "b"])
})
