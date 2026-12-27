import assert from "node:assert/strict"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { loadDomains } from "../../../src/flow/def/domain/load.ts"
import { configZone } from "../../../src/flow/time/zone.ts"
import { project, run } from "../host/helpers.ts"

const CONFIG = "version: 1\nproviders: { m: { type: mock } }\ntimezone: Europe/Paris\n"
const SAY = `version: 1
nodes:
  - { id: say, type: set, values: { at: "{{ format_date('2026-03-05T12:00:00Z', 'HH:mm') }}" } }
outputs: { at: nodes.say.output.at }
`
const CALLS = `version: 1
nodes:
  - { id: sub, type: flow, flow: inner }
  - { id: say, type: set, values: { at: "{{ format_date('2026-03-05T12:00:00Z', 'HH:mm') }}", inner: "{{ nodes.sub.output.at }}" } }
edges: [ { from: sub, to: say } ]
outputs: { at: nodes.say.output.at, inner: nodes.say.output.inner }
`

test("the domain's zone wins over the config's, and a called flow keeps the caller's", async (t) => {
  const p = project(t, { plain: SAY, outer: CALLS, inner: SAY }, CONFIG)
  p.write(".flows/domains/tokyo.yaml", "version: 1\nflows: [outer]\ntimezone: Asia/Tokyo\n")
  const host = await p.host({ schedule: false })
  assert.deepEqual((await run(host, "plain")).outputs, { at: "13:00" })
  assert.deepEqual((await run(host, "outer")).outputs, { at: "21:00", inner: "21:00" })
  // Pinned: the run keeps its zone when the files change.
  assert.equal((await run(host, "outer")).def.timezone, "Asia/Tokyo")
})

test("an unknown zone is an error that names the nearest, and two zones for one flow are warned about", (t) => {
  const p = project(t, { a: SAY }, "version: 1\ntimezone: Europe/Pari\n")
  const config = loadConfig(p.root)
  assert.match(config.problems[0]!.message, /did you mean "Europe\/Paris"/)
  p.write(".flows/domains/one.yaml", "version: 1\nflows: [a]\ntimezone: Asia/Tokio\n")
  const flows = loadFlows(p.root, config.config)
  assert.match(loadDomains(p.root, flows)[0]!.problems[0]!.message, /did you mean "Asia\/Tokyo"/)
  p.write(".flows/domains/one.yaml", "version: 1\nflows: [a]\ntimezone: Asia/Tokyo\n")
  writeFileSync(join(p.root, ".flows/domains/two.yaml"), "version: 1\nflows: [a]\ntimezone: Europe/Paris\n")
  const [flow] = loadFlows(p.root, config.config)
  assert.equal(flow!.def!.timezone, "Asia/Tokyo")
  assert.match(flow!.problems[0]!.message, /"one" \(Asia\/Tokyo\) and "two" \(Europe\/Paris\)/)
})

test("a domain file that is a link out of the project gives no zone", (t) => {
  const p = project(t, { a: SAY })
  p.write("../outside.yaml", "version: 1\nflows: [a]\ntimezone: Asia/Tokyo\n")
  mkdirSync(join(p.root, ".flows/domains"), { recursive: true })
  symlinkSync(join(p.root, "../outside.yaml"), join(p.root, ".flows/domains/away.yaml"))
  assert.equal(loadFlows(p.root, loadConfig(p.root).config)[0]!.def!.timezone, undefined)
})

test("a config broken for a moment leaves the zone as it was", (t) => {
  const p = project(t, {}, CONFIG)
  loadConfig(p.root)
  p.write(".flows/config.yaml", "timezone: [")
  assert.ok(loadConfig(p.root).problems.length)
  assert.equal(configZone(), "Europe/Paris")
})
