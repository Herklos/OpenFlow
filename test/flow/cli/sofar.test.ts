// What an agent at work has used is in `status` before its attempt ends.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { writeUsed } from "../../../src/flow/run/state/usage.ts"
import { agent, finished, project, send, start, until } from "../run/helpers.ts"
import { MAIN } from "./helpers.ts"

const statusOf = (root: string, run: string) => spawnSync(process.execPath, [MAIN, "status", run], { cwd: root, encoding: "utf8" }).stdout

test("status shows the tokens and cost of the attempt at work", async () => {
  const p = project({ f: `version: 1\nnodes: { think: ${agent("")} }\n` })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const run = await start(e, "f")
  await until(() => p.fake.held.length)
  writeUsed(p.root, run, { node: "think", visit: 1, attempt: 1 }, { usage: { input_tokens: 900, output_tokens: 100, cost_usd: 0.25 } })
  const { stdout } = spawnSync(process.execPath, [MAIN, "status", run], { cwd: p.root, encoding: "utf8" })
  assert.match(stdout, /took .*1000 tokens {2}\$0\.25/)
  assert.match(stdout, /think +running .*1000 tokens {2}\$0\.25/)
  p.fake.release("think")
})

test("status says when a step was tried more than once", async () => {
  const p = project({
    twice: `version: 1\nnodes: { think: ${agent("retry: { max: 1, delay_ms: 0 }")} }\n`,
    once: `version: 1\nnodes: { think: ${agent()} }\n`,
    each: `version: 1\nnodes: { work: ${agent("for_each: { items: \"['a', 'b']\" }")} }\n`,
  })
  const e = await p.engine()

  p.fake.script = (_, call) => (call === 1 ? new Error("no") : "ok")
  const twice = await finished(e, await start(e, "twice"))
  assert.equal(twice.nodes.think!.attempts.length, 2)
  const twiceOut = statusOf(p.root, twice.id)
  assert.match(twiceOut, /think +succeeded +\S+  \(2 attempts, last \S+\)\n/)
  assert.doesNotMatch(twiceOut, /\(2 attempts, last \S+  /)

  p.fake.script = () => "ok"
  const once = await finished(e, await start(e, "once"))
  assert.equal(once.nodes.think!.attempts.length, 1)
  const onceOut = statusOf(p.root, once.id)
  assert.match(onceOut, /think +succeeded/)
  assert.doesNotMatch(onceOut, /attempts/)

  const each = await finished(e, await start(e, "each"))
  assert.equal(each.nodes.work!.attempts.length, 2)
  assert.ok(each.nodes.work!.attempts.every((a) => a.index !== undefined))
  const eachOut = statusOf(p.root, each.id)
  assert.match(eachOut, /work +succeeded.*  2\/2 items/)
  assert.doesNotMatch(eachOut, /attempts/)

  // A new visit is not the step tried again.
  p.fake.script = () => new Error("no")
  const failed = await finished(e, await start(e, "once"))
  await p.clock.advance(60_000)
  p.fake.script = () => "ok"
  await send(e, { type: "retry", run: failed.id })
  const retried = await finished(e, failed.id)
  assert.equal(retried.nodes.think!.visit, 2)
  assert.equal(retried.nodes.think!.attempts.length, 2)
  const visitOut = statusOf(p.root, retried.id)
  assert.match(visitOut, /think +succeeded +\(visit 2\)/)
  assert.doesNotMatch(visitOut, /attempts/)

  // Still running, and the journal has no usage yet: the last attempt's figures come from soFar.
  p.fake.script = (request) => (p.fake.calls.filter((c) => c.run === request.run).length === 1 ? new Error("no") : "hang")
  const hanging = await start(e, "twice")
  await until(() => p.fake.held.some((h) => h.request.run === hanging))
  writeUsed(p.root, hanging, { node: "think", visit: 1, attempt: 2 }, { usage: { input_tokens: 180000, output_tokens: 3854, cost_usd: 0.2397 } })
  const hangOut = statusOf(p.root, hanging)
  assert.match(hangOut, /think +running .*\(2 attempts, last \S+  183854 tokens {2}\$0\.2397\)/)
  p.fake.release("think")
})
