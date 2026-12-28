// The digest goes out once at its time, says nothing when there is nothing, and quiet hours hold the rest.
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { recordSpent } from "../../../src/flow/limits/spent.ts"
import { buildDigest } from "../../../src/flow/ops/digest.ts"
import { Journal, journalPath } from "../../../src/flow/run/journal.ts"
import { isQuiet, lastStrike } from "../../../src/flow/ops/quiet.ts"
import { project, run, settle, until } from "../host/helpers.ts"

const ASK = `version: 1\nnodes:\n  ok: { type: human, prompt: "Ok?", due: 1h }\n`
const config = (quiet = "") => `version: 1
providers: { m: { type: mock } }
notify:
  - { on: [digest], at: "08:00", command: [sh, -c, "cat >> digest.ndjson"] }
  - { on: [needs], command: [sh, -c, "cat >> needs.ndjson"] }
${quiet}`

// Empty between the shell creating the file and `cat` writing it.
const lines = (root: string, file: string) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])

test("quiet windows cross midnight, and the last strike may be yesterday's", () => {
  const at = (h: number, m = 0) => new Date(2026, 2, 5, h, m)
  assert.equal(isQuiet("22:00-07:00", at(23)), true)
  assert.equal(isQuiet("22:00-07:00", at(6, 59)), true)
  assert.equal(isQuiet("22:00-07:00", at(7)), false)
  assert.equal(isQuiet("12:00-13:00", at(12, 30)), true)
  assert.equal(lastStrike("08:00", at(7)).getDate(), 4)
})

test("the config wants a time for a digest and two times for quiet", (t) => {
  const p = project(t, {}, `version: 1\nquiet: "22-7"\nnotify:\n  - { on: [digest], command: [true-cmd] }\n`)
  const messages = loadConfig(p.root).problems.map((x) => `${x.path}: ${x.message}`)
  assert.ok(messages.some((m) => m.startsWith("quiet:")), messages.join("\n"))
  assert.ok(messages.some((m) => m.startsWith("notify.0.at:")), messages.join("\n"))
})

test("a digest goes once when its time comes; quiet hours hold questions, not due dates", async (t) => {
  const p = project(t, { ask: ASK }, config(`quiet: "22:00-07:00"\n`))
  let clock = new Date(2026, 2, 5, 23, 0)
  const now = () => new Date(clock)
  const host = await startHost({ root: p.root, now, log: () => {} })
  t.after(() => host.close())
  const asked = await run(host, "ask")
  assert.equal(asked.status, "waiting")
  assert.ok(asked.nodes.ok!.request!.due, "the due date is set as always")
  const second = await run(host, "ask")
  await settle()
  assert.equal(lines(p.root, "needs.ndjson").length, 0)
  await host.engine.apply({ type: "decide", run: second.id, node: "ok", choice: "approve" })

  clock = new Date(2026, 2, 6, 7, 30)
  await until(() => lines(p.root, "needs.ndjson").length === 1)
  assert.equal(lines(p.root, "needs.ndjson")[0].run, asked.id, "the answered question is not sent")
  assert.equal(lines(p.root, "digest.ndjson").length, 0)

  clock = new Date(2026, 2, 6, 8, 1)
  await until(() => lines(p.root, "digest.ndjson").length === 1)
  const [digest] = lines(p.root, "digest.ndjson")
  assert.equal(digest.event, "digest")
  assert.equal(digest.waiting.length, 1)
  assert.equal(digest.waiting[0].late, true)
  assert.match(digest.text, /1 late/)
  await settle()
  assert.equal(lines(p.root, "digest.ndjson").length, 1)
})

test("nothing to say sends nothing", async (t) => {
  const p = project(t, { ask: ASK }, config())
  let clock = new Date(2026, 2, 5, 7, 0)
  const host = await startHost({ root: p.root, now: () => new Date(clock), log: () => {} })
  t.after(() => host.close())
  await settle()
  clock = new Date(2026, 2, 5, 8, 5)
  await settle()
  assert.equal(lines(p.root, "digest.ndjson").length, 0)
})

test("the digest counts what was cut off or stopped late, evaluations too, and says which cap will be passed", async (t) => {
  const p = project(t, { x: "version: 1\nnodes: { a: { type: set, values: { n: 1 } } }\n" }, `version: 1\nproviders: { m: { type: mock } }\ntimezone: UTC\nlimits: { day_cost_usd: 1 }\n`)
  const now = new Date()
  const at = new Date(now.getTime() - 1000).toISOString()
  const journal = Journal.open(journalPath(p.root, "r-cut"))
  journal.append("run_created", { flow: "x", def: { nodes: [], edges: [] }, inputs: {} }, at)
  for (const [type, data] of [
    ["attempt_finished", { node: "a", visit: 1, attempt: 1, status: "failed", usage: { cost_usd: 1 } }],
    ["attempt_spent", { node: "a", visit: 1, attempt: 1, usage: { cost_usd: 2, input_tokens: 5 } }],
    ["node_interrupted", { node: "a", visit: 1, attempt: 2, usage: { cost_usd: 4, output_tokens: 7 } }],
  ] as const) journal.append(type, data, at)
  journal.close()
  recordSpent(p.root, { flows: ["x"], node: "eval", adapter: "m", cost: 8, ts: at })
  // Three days before with something spent from this time of day on.
  for (const days of [1, 2, 3]) recordSpent(p.root, { flows: ["x"], node: "eval", adapter: "m", cost: 2, ts: new Date(now.getTime() - days * 86_400_000).toISOString() })
  const since = new Date(now.getTime() - 60_000).toISOString()
  const found = buildDigest(p.root, since, now)!
  assert.deepEqual(found.spent, { cost_usd: 15, tokens: 12 })
  assert.match(found.text, /daily caps: 1\n {2}everything has reached its cap of \$1\.00/)
  assert.equal(found.over![0]!.name, "")
  assert.equal(buildDigest(p.root, since, now, ["other"])!.spent.cost_usd, 0)
})
