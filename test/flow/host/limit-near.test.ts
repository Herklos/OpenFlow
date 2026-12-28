// `limit_near`: once a day for each level, from a host, also after a restart, and no run waits for it.
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { project, run, settle, until } from "./helpers.ts"

const FLOW = "version: 1\nnodes: { a: { type: agent, prompt: hi } }\n"
const APPEND = `[sh, -c, "cat >> near.ndjson"]`
const config = (limits: string, notify = `  - { on: [limit_near], command: ${APPEND} }`) =>
  `version: 1\ndefault_provider: m\nproviders: { m: { type: mock, cost_usd: 0.3 } }\nlimits: ${limits}\nnotify:\n${notify}\n`

const lines = (root: string): any[] => (existsSync(join(root, "near.ndjson")) ? readFileSync(join(root, "near.ndjson"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])

function setup(t: TestContext, text: string) {
  return project(t, { x: FLOW, y: FLOW }, text)
}

test("said once for each level when its part is spent, not again after a restart, and the run goes on", async (t) => {
  const p = setup(t, config("{ day_cost_usd: 1, day_cost_by_provider: { m: 100 } }"))
  const host = await p.host()
  for (let i = 0; i < 2; i++) assert.equal((await run(host, "x")).status, "succeeded")
  await settle()
  assert.equal(lines(p.root).length, 0, "0.60 of 1.00")
  assert.equal((await run(host, "x")).status, "succeeded")
  await until(() => lines(p.root).length === 1)
  const [near] = lines(p.root)
  assert.deepEqual([near.event, near.level, near.name, near.day_cost_usd, near.spent_usd, near.hint], ["limit_near", "all", "", 1, 0.9, "openflow limits"])
  assert.equal((await run(host, "x")).status, "succeeded", "a warning holds nothing back: the cap is not reached at 0.90")
  assert.equal((await run(host, "x")).status, "paused")
  await host.close()
  const next = await p.host()
  await settle()
  assert.equal(lines(p.root).length, 1)
  await next.close()
})

test("warn_at 0 turns it off; a target of one flow hears only of what concerns it", async (t) => {
  const off = setup(t, config("{ day_cost_usd: 0.3, warn_at: 0 }"))
  const quiet = await off.host()
  await run(quiet, "x")
  await settle()
  assert.equal(lines(off.root).length, 0)
  await quiet.close()

  const p = setup(t, config("{ warn_at: 0.5 }", `  - { on: [limit_near], flows: [y], command: ${APPEND} }`))
  for (const flow of ["x", "y"]) p.write(`.flows/flows/${flow}.yaml`, `${FLOW}budget: { day_cost_usd: 0.4 }\n`)
  const host = await p.host()
  await run(host, "x")
  await settle()
  assert.equal(lines(p.root).length, 0)
  await run(host, "y")
  await until(() => lines(p.root).length === 1)
  assert.equal(lines(p.root)[0].name, "y")
})

test("a host that only carries one run says it too, as it closes", async (t) => {
  const p = setup(t, config("{ day_cost_usd: 0.3 }"))
  const host = await p.host({ schedule: false })
  await run(host, "x")
  await host.close()
  assert.equal(lines(p.root).length, 1)
})

test("an entry without `on` hears it; a part of a cap is from 0 to 1", (t) => {
  const p = setup(t, config("{ warn_at: 2 }", `  - { command: ${APPEND} }`))
  const found = loadConfig(p.root)
  assert.deepEqual(found.problems.map((x) => x.path), ["limits.warn_at"])
  assert.deepEqual(found.config.notify![0]!.on, ["needs", "failed", "paused", "limit_near"])
})
