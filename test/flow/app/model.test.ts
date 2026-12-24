import { test } from "node:test"
import assert from "node:assert/strict"
import { ago, duration, usageText } from "../../../apps/openflow/src/model/format.ts"
import { coerceForm, enumOptions, initialForm } from "../../../apps/openflow/src/model/inputs.ts"
import { RUN_STATUSES, runActions, statusLook } from "../../../apps/openflow/src/model/status.ts"
import { appendLog, describeEvent, mergeEvents } from "../../../apps/openflow/src/model/timeline.ts"
import type { InputSpec, FlowEvent } from "../../../src/flow/types.ts"

const specs: Record<string, InputSpec> = {
  issue: { type: "string", required: true },
  count: { type: "number", default: 3 },
  dry: { type: "boolean" },
  area: { type: "string", enum: ["web", "cli"], default: "web" },
  level: { type: "number", enum: [1, 2] },
  extra: { type: "json" },
}

test("the form starts from the defaults", () => {
  assert.deepEqual(initialForm(specs), { count: "3", area: '"web"' })
})

test("values keep their declared types", () => {
  const { inputs, errors } = coerceForm(specs, { issue: "x", count: "7.5", dry: true, area: '"cli"', level: "2", extra: '{"a":[1]}' })
  assert.deepEqual(errors, {})
  assert.deepEqual(inputs, { issue: "x", count: 7.5, dry: true, area: "cli", level: 2, extra: { a: [1] } })
})

test("untouched optional inputs are left out", () => {
  assert.deepEqual(coerceForm(specs, { issue: "x" }), { inputs: { issue: "x" }, errors: {} })
})

test("missing, malformed and out of list values are reported", () => {
  const { errors } = coerceForm(specs, { issue: "  ", count: "many", extra: "{", area: '"mars"' })
  assert.deepEqual(errors, { issue: "Required", count: "Enter a number", extra: "Not valid JSON", area: "Pick one of the choices" })
})

test("a required boolean left off is false", () => {
  assert.deepEqual(coerceForm({ ok: { type: "boolean", required: true } }, {}).inputs, { ok: false })
})

test("enum choices offer a blank only without a default", () => {
  assert.equal(enumOptions(specs.area!)[0]!.label, "web")
  assert.deepEqual(enumOptions(specs.level!)[0], { value: "", label: "Not set" })
})

test("every status has a mark and a word, and they differ", () => {
  const all = [...RUN_STATUSES, "pending", "retrying", "interrupted", "skipped"]
  for (const status of all) assert.ok(statusLook(status).mark && statusLook(status).label)
  assert.equal(statusLook("constructor").label, "constructor")
})

test("run actions follow the status", () => {
  assert.deepEqual(runActions("running"), ["pause", "cancel"])
  assert.deepEqual(runActions("paused"), ["resume", "cancel"])
  assert.deepEqual(runActions("failed"), ["retry"])
  assert.deepEqual(runActions("succeeded"), [])
})

test("times and usage read plainly", () => {
  assert.equal(duration(65_000), "1m 5s")
  assert.equal(duration(7_200_000), "2h")
  assert.equal(ago("2026-01-01T00:00:00Z", Date.parse("2026-01-01T02:30:00Z")), "2h ago")
  assert.equal(usageText({ input_tokens: 1200, cost_usd: 0.5 }), "1,200 tokens in, $0.500")
})

const event = (seq: number, type: string, data: Record<string, unknown>): FlowEvent => ({ seq, type, data, ts: "2026-01-01T00:00:00Z", prev: "", hash: "" })

test("events read as sentences", () => {
  assert.equal(describeEvent(event(1, "node_started", { node: "build", visit: 2 })).text, "build started, visit 2")
  assert.equal(describeEvent(event(2, "attempt_finished", { node: "t", index: 0, attempt: 1, status: "failed", error: { message: "boom" } })).text, "t, item 1: attempt 1 failed: boom")
  assert.equal(describeEvent(event(3, "edges_resolved", { node: "r", edges: {}, loop: { edge: "r->b" } })).text, "r sent the run back (r->b)")
  assert.equal(describeEvent(event(4, "something_new", {})).text, "something_new")
})

test("merged events drop repeats and logs keep their tail", () => {
  const have = [event(0, "run_created", {}), event(1, "run_started", {})]
  assert.deepEqual(mergeEvents(have, [have[1]!, event(2, "run_paused", {})]).map((e) => e.seq), [0, 1, 2])
  assert.equal(appendLog("abcd", "ef", 3), "def")
})
