import { test } from "node:test"
import assert from "node:assert/strict"
import { ago, duration, usageText } from "../../../apps/openflow/src/model/format.ts"
import { choiceText } from "../../../apps/openflow/src/data/format.ts"
import { errorText } from "../../../apps/openflow/src/model/node-text.ts"
import { coerceForm, enumOptions, initialForm } from "../../../apps/openflow/src/model/inputs.ts"
import { asDrawn, RUN_STATUSES, runActions, statusLook } from "../../../apps/openflow/src/model/status.ts"
import { appendLog, describeEvent, mergeEvents } from "../../../apps/openflow/src/model/timeline.ts"
import type { InputSpec, FlowEvent, RunState } from "../../../src/flow/types.ts"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { byDay } from "../../../apps/openflow/src/model/groups.ts"
import { findEntries, withRecords } from "../../../apps/openflow/src/model/goto.ts"
import { nameFromTitle, nameProblem, newFlowSource } from "../../../apps/openflow/src/model/new-flow.ts"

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
  assert.match(errors.extra!, /^Not valid JSON\. /)
  assert.deepEqual({ ...errors, extra: "" }, { issue: "Required", count: "Enter a number such as 1250 or 12.5", extra: "", area: "Pick one of the choices" })
})

test("a required boolean left off is false", () => {
  assert.deepEqual(coerceForm({ ok: { type: "boolean", required: true } }, {}).inputs, { ok: false })
})

test("enum choices offer a blank only without a default", () => {
  assert.equal(enumOptions(specs.area!)[0]!.label, "Web")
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

test("runs are grouped by the day they were created, newest first", () => {
  const now = new Date(2026, 11, 24, 12).getTime()
  const at = (day: number, hour: number) => ({ created_at: new Date(2026, 11, day, hour).toISOString() })
  assert.deepEqual(byDay([at(24, 9), at(24, 1), at(23, 23), at(20, 8)], now).map((g) => [g.day, g.runs.length]), [["Today", 2], ["Yesterday", 1], ["Sunday 20 December", 1]])
})

test("go to finds by every word and puts actions first", () => {
  const entries = [
    { id: "f", label: "Fix a bug", detail: "bug-fix", group: "Flows" as const },
    { id: "r", label: "Run Fix a bug", group: "Actions" as const },
    { id: "h", label: "Hello", group: "Flows" as const },
  ]
  assert.deepEqual(findEntries(entries, "bug fix").map((e) => e.id), ["r", "f"])
  assert.deepEqual(findEntries(entries, "zzz"), [])
  assert.equal(findEntries(entries, "").length, 3)
  // A record found by its title goes before one that only mentions the word, and both stand before the runs.
  const record = (id: string, label: string) => ({ id, label, group: "Records" as const })
  const all = withRecords([{ id: "run", label: "Acme", group: "Runs" }], [record("1", "Letter"), record("2", "To Acme"), record("3", "Acme")], "acme", 2)
  assert.deepEqual(all.map((e) => e.id), ["3", "2", "run"])
})

test("a new flow has a safe name and a source the parser accepts", () => {
  assert.equal(nameFromTitle("Héllo, World: 2!"), "hello-world-2")
  assert.equal(nameFromTitle("42 things"), "things")
  assert.equal(nameProblem("ship", ["ship"]), "A flow with this name already exists")
  assert.notEqual(nameProblem("Ship it", []), "")
  const root = mkdtempSync(join(tmpdir(), "of-new-"))
  mkdirSync(join(root, ".flows/flows"), { recursive: true })
  writeFileSync(join(root, ".flows/config.yaml"), "version: 1\nproviders: { fake: { type: mock } }\n")
  writeFileSync(join(root, ".flows/flows/fresh.yaml"), newFlowSource('Say "hi": now'))
  const found = loadFlow(root, loadConfig(root).config, "fresh")!
  assert.deepEqual(found.problems, [])
  assert.equal(found.def!.title, 'Say "hi": now')
  rmSync(root, { recursive: true, force: true })
})

test("a paused run draws the step it holds as paused", () => {
  const run = { status: "paused", nodes: { a: { id: "a", status: "waiting", held: { why: "paused", since: "" } }, b: { id: "b", status: "waiting" } } } as unknown as RunState
  assert.deepEqual(Object.values(asDrawn(run).nodes).map((n) => n.status), ["paused", "waiting"])
  const going = { ...run, nodes: { b: run.nodes.b! } } as RunState
  assert.equal(asDrawn(going), going)
})

test("choices read as words, names stay as written", () => {
  assert.deepEqual(["to_pay", "ok", "gpt-6", "in-review", "EUR"].map(choiceText), ["To pay", "Ok", "gpt-6", "In review", "EUR"])
  assert.equal(errorText({ code: "items_failed", message: "1 of 4 items failed; item 1: no address" }), "1 of 4 items failed, no address")
})
