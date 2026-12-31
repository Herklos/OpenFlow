import { test } from "node:test"
import assert from "node:assert/strict"
import { createGesture, meanwhile, startDraft, updateGesture } from "../../../../apps/openflow/src/records/model/form.ts"
import { applyPending, buildTree, columnId, dayOf, defaultColumns, groupColumns, moveChange, moveGesture, recordDays, selfLink, totalText, type TreeNode } from "../../../../apps/openflow/src/records/model/records.ts"
import { problemLines } from "../../../../apps/openflow/src/records/model/problems.ts"
import type { FlowRecord, Gesture, KindDef } from "../../../../src/flow/types.ts"

const kind: KindDef = {
  version: 1, name: "task", prefix: "T", title_field: "title",
  statuses: [{ id: "open" }, { id: "shut", done: true }, { id: "doing" }],
  fields: { parent: { type: "link", kind: "task" }, size: { type: "number" }, due: { type: "string", format: "date" }, urgent: { type: "boolean" }, notes: { type: "string", format: "markdown" } },
}
const rec = (id: string, status: string, fields: FlowRecord["fields"] = {}): FlowRecord => ({ id, kind: "task", title: id.toLowerCase(), status, fields, body: "", created_at: "", updated_at: "", updated_by: "owner", hash: `${id}-1` })
const shape = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children.length ? [n.key, shape(n.children)] : n.key))

test("board columns follow the kind, finished last, and keep what the file does not name", () => {
  const columns = groupColumns(kind, "status", [rec("A", "doing"), rec("B", "lost"), rec("C", "doing")], {})
  assert.deepEqual(columns.map((c) => [c.title, c.count]), [["Open", 0], ["Doing", 2], ["Shut", 0], ["Lost", 1]])
  const urgent = groupColumns(kind, "urgent", [rec("A", "open"), rec("B", "open", { urgent: true })], {})
  assert.deepEqual(urgent.map((c) => [c.title, c.count]), [["Yes", 1], ["No", 0], ["No urgent", 1]])
  const under = groupColumns(kind, "parent", [rec("A", "open", { parent: "T-9" })], { "T-9": { id: "T-9", kind: "task", title: "Root" } })
  assert.deepEqual(under.map((c) => c.title), ["Root"])
})

test("a move sends the status or the field with the hash that was seen", () => {
  assert.deepEqual(moveGesture(rec("A", "open"), "status", "doing"), { type: "record", action: "update", kind: "task", id: "A", status: "doing", base: "A-1" })
  assert.deepEqual(moveGesture(rec("A", "open"), "size", null), { type: "record", action: "update", kind: "task", id: "A", fields: { size: null }, base: "A-1" })
  assert.equal(columnId(null), "unset")
})

test("a move shows at once, and gives way to what the server says next", () => {
  const pending = { A: { base: "A-1", change: moveChange("status", "doing") } }
  assert.equal(applyPending([rec("A", "open")], pending)[0]!.status, "doing")
  assert.equal(applyPending([{ ...rec("A", "shut"), hash: "A-2" }], pending)[0]!.status, "shut")
})

test("a tree holds parents, children and orphans, and a circle does not hang it", () => {
  const nodes = buildTree(kind, "parent", [
    rec("A", "open"), rec("B", "open", { parent: "A" }), rec("C", "open", { parent: "B" }), rec("D", "open", { parent: "GONE" }),
    rec("E", "open", { parent: "F" }), rec("F", "open", { parent: "E" }), rec("G", "open", { parent: "E" }), rec("H", "open", { parent: "H" }),
  ], {})
  assert.deepEqual(shape(nodes), [["A", [["B", ["C"]]]], "D", ["E", ["F", "G"]], "H"])
  assert.match(nodes[1]!.note!, /GONE/)
  assert.match(nodes[2]!.note!, /circle/)
  assert.deepEqual(shape(buildTree(kind, "status", [rec("A", "shut")], {})), [['v:"shut"', ["A"]]])
})

test("the calendar places records by their date and counts the rest", () => {
  const { days, undated } = recordDays([rec("A", "open", { due: "2026-03-04" }), rec("B", "open", { due: "soon" }), rec("C", "open")], "due")
  assert.deepEqual([[...days.keys()], undated], [["2026-03-04"], 2])
  assert.equal(dayOf("2026-03-04T10:00"), "2026-03-04")
  assert.equal(dayOf("2026-13-04"), undefined)
  assert.equal(selfLink(kind), "parent")
  assert.deepEqual(defaultColumns(kind), ["parent", "size", "due", "urgent"])
})

test("a tree is offered for a link to one parent, not for one that takes several", () => {
  const link = { type: "link", kind: "task" } as const
  assert.equal(selfLink({ ...kind, fields: { needs: { ...link, many: true } } }), undefined)
  assert.equal(selfLink({ ...kind, fields: { needs: { ...link, many: true }, under: link } }), "under")
})

test("a new record needs a title, and a save sends only what changed", () => {
  assert.equal(createGesture(kind, startDraft(kind)).errors.title, "Required")
  const made = createGesture(kind, { ...startDraft(kind), title: " New ", links: { parent: ["A"] }, values: { size: "3" } })
  assert.deepEqual(made.gesture, { type: "record", action: "create", kind: "task", title: "New", status: "open", fields: { size: 3, parent: "A" }, body: undefined })
  const start = startDraft(kind, rec("B", "open", { size: 2, parent: "A", due: "2026-03-04" }))
  assert.equal(updateGesture(kind, "B", start, start, "B-1").gesture, undefined)
  const changed = updateGesture(kind, "B", start, { ...start, values: { ...start.values, size: "" }, links: { parent: [] }, body: "x" }, "B-1")
  assert.deepEqual(changed.gesture, { type: "record", action: "update", kind: "task", id: "B", base: "B-1", body: "x", fields: { size: null, parent: null } })
  assert.equal(updateGesture(kind, "B", start, { ...start, values: { ...start.values, size: "many" } }, "B-1").errors.size, "Enter a number such as 1250 or 12.5")
})

test("a save that meets a newer file tells which fields others changed and which clash", () => {
  const kind = { name: "invoice", title_field: "title", statuses: [{ id: "new" }], fields: { amount: { type: "number" }, note: { type: "string" } } } as unknown as KindDef
  const record = (title: string, fields: Record<string, unknown>) => ({ id: "INV-1", kind: "invoice", title, status: "new", fields }) as unknown as FlowRecord
  const mine = { type: "record", action: "update", kind: "invoice", id: "INV-1", title: "Mine" } as Gesture
  assert.deepEqual(meanwhile(kind, record("A", { amount: 1 }), record("A", { amount: 2 }), mine), { theirs: ["Amount"], both: [] })
  assert.deepEqual(meanwhile(kind, record("A", { amount: 1 }), record("B", { amount: 1 }), mine), { theirs: ["Title"], both: ["Title"] })
})

test("a problem many records share is told once, errors first", () => {
  const problem = (id: string, path: string, message: string, severity: "error" | "warning") => ({ id, path, message, severity, kind: "task", file: `${id}.md` })
  const lines = problemLines(kind, [
    ...Array.from({ length: 7 }, (_, i) => problem(`T-${i}`, "fields.old_name", 'kind "task" has no such field', "warning")),
    problem("T-1", "fields.due", "is required and missing", "warning"),
    problem("T-2", "status", '"lost" is not a status of task', "error"),
  ])
  assert.deepEqual(lines.map((l) => l.text), ['1 record has a problem in “Status”: "lost" is not a status of task', "7 records have a value in “Old name”, which is not a field of this kind.", "1 record has no “Due”."])
  assert.deepEqual([lines[1]!.ids.length, lines[1]!.more], [5, 2])
})

test("the total of a money column keeps currencies apart", () => {
  const money: KindDef = { ...kind, fields: { amount: { type: "number", format: "money", unit: "EUR", unit_from: "currency" }, currency: { type: "string" } } }
  const rows = [rec("A", "open", { amount: 10, currency: "USD" }), rec("B", "open", { amount: 2 }), rec("C", "open", { amount: 1, currency: "EUR" }), rec("D", "open")]
  assert.equal(totalText(money, "amount", rows), "€3 and US$10")
  assert.equal(totalText(money, "amount", rows.slice(3)), undefined)
})
