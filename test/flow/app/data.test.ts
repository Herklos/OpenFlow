import { test } from "node:test"
import assert from "node:assert/strict"
import { durationWords, isNumeric, plainName, valueText } from "../../../apps/openflow/src/data/format.ts"
import { itemLine, itemOrder, itemRows } from "../../../apps/openflow/src/data/items.ts"
import { alikeObjects, diffLines, isDiff, isHttps, looksMarkdown } from "../../../apps/openflow/src/data/shape.ts"
import { nextSorting, sortRows } from "../../../apps/openflow/src/data/sort.ts"
import { coerceForm, durationInput, initialForm, listEntries, parseDuration, parseNumber, untouched } from "../../../apps/openflow/src/model/inputs.ts"
import type { FlowEvent, InputSpec } from "../../../src/flow/types.ts"

test("names read in plain words", () => {
  assert.equal(plainName("publish_on"), "Publish on")
  assert.equal(plainName("publishOn"), "Publish on")
  assert.equal(plainName("API_url"), "API url")
  assert.equal(plainName("dry-run"), "Dry run")
})

test("a value reads in one line", () => {
  const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" }).format(12.5)
  assert.equal(valueText(12.5, { format: "money", unit: "EUR" }), money)
  assert.match(valueText(3, { format: "money", unit: "not a code" }), /^3 not a code$/)
  assert.equal(valueText(42, { format: "percent" }), "42%")
  assert.equal(valueText(5400, { format: "duration" }), "1h 30m")
  assert.equal(valueText(3, { unit: "pages" }), "3 pages")
  assert.equal(valueText(null), "None")
  assert.equal(valueText(undefined), "None")
  assert.equal(valueText(false), "No")
  assert.equal(valueText(["a", "b"]), "a, b")
  assert.equal(valueText([{}, {}]), "2 items")
  assert.equal(valueText({ name: "Ada", age: 3 }), "Ada")
  assert.equal(valueText({ a: 1, b: 2 }), "2 values")
  assert.equal(valueText("two\n  lines"), "two lines")
  assert.equal(durationWords(90061), "1d 1h 1m 1s")
})

test("a date alone is the same day in every time zone", () => {
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 1)))
  assert.equal(valueText("2026-01-01", { format: "date" }), day)
  assert.equal(valueText("soon", { format: "date" }), "soon")
  assert.equal(valueText("2026-13-45", { format: "date" }), "2026-13-45")
})

test("numeric columns", () => {
  assert.equal(isNumeric(undefined, 1), true)
  assert.equal(isNumeric({ format: "money" }, null), true)
  assert.equal(isNumeric(undefined, "1"), false)
  assert.equal(isNumeric({ format: "date" }, 1), false)
})

test("shapes are told apart", () => {
  const diff = "--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- gone\n+new"
  assert.equal(isDiff(diff), true)
  assert.equal(isDiff("- a\n- b"), false)
  assert.deepEqual(diffLines(diff).map((l) => l.kind), ["file", "file", "hunk", "remove", "add"])
  assert.equal(looksMarkdown("# Title\ntext"), true)
  assert.equal(looksMarkdown("one\ntwo"), false)
  assert.equal(isHttps("https://a.example/x"), true)
  assert.equal(isHttps("javascript:alert(1)"), false)
  assert.equal(alikeObjects([{ a: 1, b: 2 }, { a: 3 }]), true)
  assert.equal(alikeObjects([{ a: 1 }, { b: 2 }, { c: 3 }]), false)
  assert.equal(alikeObjects([1, 2]), false)
})

test("a column sorts up, down, then returns to the order given", () => {
  const rows = [{ sort: [2] }, { sort: [null] }, { sort: [10] }, { sort: [1] }]
  const up = nextSorting(null, 0)
  const down = nextSorting(up, 0)
  assert.deepEqual(sortRows(rows, up).map((r) => r.sort[0]), [1, 2, 10, null])
  assert.deepEqual(sortRows(rows, down).map((r) => r.sort[0]), [10, 2, 1, null])
  assert.equal(nextSorting(down, 0), null)
  assert.equal(sortRows(rows, null), rows)
})

const event = (seq: number, type: string, data: Record<string, unknown>): FlowEvent => ({ seq, type, data: { node: "each", visit: 1, ...data }, ts: `2026-01-01T00:00:0${seq}Z`, prev: "", hash: "" })

test("items come from the journal, failed first", () => {
  const events = [
    event(1, "attempt_started", { index: 0, attempt: 1 }),
    event(2, "attempt_started", { index: 1, attempt: 1 }),
    event(3, "attempt_finished", { index: 0, status: "succeeded", output: { note: "# Fine\nmore" } }),
    event(4, "attempt_finished", { index: 1, status: "failed", error: { message: "boom" } }),
  ]
  const rows = itemOrder(itemRows(events, "each", 1, 3, true))
  assert.deepEqual(rows.map((r) => [r.index, r.status]), [[1, "failed"], [0, "succeeded"], [2, "skipped"]])
  assert.deepEqual(rows.map(itemLine), ["boom", "Fine", ""])
  const past = itemRows(events, "each", 1, 3, false, Date.parse("2026-01-01T00:00:02Z"))
  assert.deepEqual(past.map((r) => r.status), ["running", "running", "pending"])
})

test("a retry shows the items it kept as they were", () => {
  const events = [
    event(1, "attempt_finished", { index: 0, status: "succeeded", output: "first" }),
    event(2, "attempt_finished", { index: 1, status: "failed", error: { message: "boom" } }),
    event(3, "node_started", { visit: 2, kept: { visit: 1, items: [[0, 0]] } }),
    event(4, "attempt_finished", { visit: 2, index: 1, status: "succeeded", output: "second" }),
  ]
  assert.deepEqual(itemRows(events, "each", 2, 2, true).map((r) => [r.index, r.status, r.output]), [[0, "succeeded", "first"], [1, "succeeded", "second"]])
})

const specs: Record<string, InputSpec> = {
  wait: { type: "number", format: "duration", default: 5400 },
  tags: { type: "json", format: "list", items: ["a", "b"], default: ["a"] },
  names: { type: "json", format: "list", required: true },
  at: { type: "string", format: "datetime" },
}

test("durations and lists are typed as people write them and sent as values", () => {
  assert.deepEqual(initialForm(specs), { wait: "1h 30m", tags: '["a"]' })
  assert.deepEqual(coerceForm(specs, { wait: "2m 5s", tags: "[]", names: '["x"," ",""]' }).inputs, { wait: 125, tags: [], names: ["x"] })
  assert.deepEqual(coerceForm(specs, { names: '[""]' }).errors, { names: "Required" })
  assert.match(coerceForm(specs, { wait: "soon", names: '["x"]' }).errors.wait!, /1h 30m/)
  assert.equal(parseDuration("90"), 90)
  assert.equal(parseDuration("1.5h"), 5400)
  assert.equal(parseDuration("1h x"), undefined)
  assert.equal(durationInput(0), "0s")
  assert.equal(durationInput(90061), "1d 1h 1m 1s")
  assert.deepEqual(listEntries("{"), [])
})

test("a moment is sent with the reader's offset and keeps its instant", () => {
  const form = initialForm({ at: { type: "string", format: "datetime", default: "2026-03-05T10:00:00Z" } })
  const sent = coerceForm(specs, { at: form.at!, names: '["x"]' }).inputs.at as string
  assert.match(sent, /[+-]\d\d:\d\d$/)
  assert.equal(Date.parse(sent), Date.parse("2026-03-05T10:00:00Z"))
})

test("numbers take one decimal comma, and an error goes once its field is typed in", () => {
  assert.deepEqual(["12,5", "12.5", "-3", "0,125", "1,500", "1.000,5", "x", ""].map(parseNumber), [12.5, 12.5, -3, 0.125, undefined, undefined, undefined, undefined])
  const errors = { a: "Required", b: "Required" }
  assert.deepEqual(untouched(errors, { a: "", b: "" }, { a: "x", b: "" }), { b: "Required" })
  assert.equal(untouched(errors, { c: 1 }, { c: 2 }), errors)
})
