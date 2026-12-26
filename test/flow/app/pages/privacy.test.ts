import { test } from "node:test"
import assert from "node:assert/strict"
import { caseCount, foundBy, goes, linksOf, nothingAbout, recordOf, runOf, storeWords, whyDue } from "../../../../apps/openflow/src/privacy/model.ts"
import type { KindDef } from "../../../../src/flow/types.ts"
import type { ForgetPlanPayload } from "../../../../src/flow/web/contract.ts"

const plan = (more: Partial<ForgetPlanPayload> = {}): ForgetPlanPayload => ({ id: "G-1", kind: "guest", title: "Ada Moss", values: [], short: [], history: 0, runs: [], stores: [], links: [], cases: [], kept: [], may: [], cancels: [], tracked: false, plan: "0", unreachable: [], ...more })

test("what goes is said by place, and an unknown place by its path", () => {
  assert.deepEqual(goes(plan()), ["The record"])
  assert.deepEqual(goes(plan({ history: 2, stores: [{ path: ".flows/state/polls.json", labels: [] }] })), ["The record and its history of 2 changes", "Items already taken from a service"])
  assert.deepEqual(storeWords([{ path: ".flows/state/flows/a.json" }, { path: ".flows/state/flows/b.json" }, { path: "else/where" }]), ["What a flow remembers between runs, 2 files", "else/where"])
})

test("how a person was found names fields and never values", () => {
  const values = [{ label: "record id", text: "G-1" }, { label: "title", text: "Ada Moss" }, { label: "email", text: "ada@example.com" }, { label: "email", text: "old@example.com" }, { label: "city", text: "Bern", weak: true }]
  assert.equal(foundBy(plan({ values }), (name) => name.toUpperCase()), "its id, its title and EMAIL")
})

test("links that must be filled stay, and cases are counted", () => {
  const { cleared, stuck } = linksOf(plan({ links: [{ id: "A-1", field: "guest", required: false }, { id: "A-2", field: "guest", required: true }] }))
  assert.deepEqual([cleared.map((l) => l.id), stuck.map((l) => l.id)], [["A-1"], ["A-2"]])
  assert.equal(caseCount(plan({ cases: [{ path: "a", cases: ["x", "y"] }, { path: "b", cases: ["z"] }] })), 3)
  const none = { text: "x", records: [], runs: [], knowledge: [], evals: [], files: [] }
  assert.ok(nothingAbout(none))
  assert.ok(!nothingAbout({ ...none, knowledge: [".flows/state/knowledge/a.json"] }))
})

test("a record past its time says why with the title of the field", () => {
  const due = { id: "G-1", kind: "guest", title: "", since: "2026-03-04", due: "2026-08-31", why: "a guest is kept 180 days after its depart" }
  const kind: KindDef = { version: 1, name: "guest", prefix: "G", statuses: [], fields: { depart: { type: "string", title: "Leaves", format: "date" } }, title_field: "title", keep_for_days: 180, after: "depart" }
  assert.equal(whyDue(due, kind), "kept 180 days after Leaves, 4 Mar 2026")
  assert.equal(whyDue(due, { ...kind, after: undefined }), "kept 180 days after its last change, 4 Mar 2026")
  assert.equal(whyDue(due), due.why)
})

test("a record among the files is known by its path", () => {
  assert.equal(recordOf(".flows/records/lease/LSE-1.md"), "LSE-1")
  assert.equal(recordOf(".flows/records/lease/LSE-1.md.txt"), undefined)
  assert.equal(recordOf("docs/LSE-1.md"), undefined)
  assert.equal(runOf(".flows/runs/r-20261226-083310-8534"), "r-20261226-083310-8534")
})
