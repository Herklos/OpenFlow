// What an agent at work has used is in `status` before its attempt ends.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { writeUsed } from "../../../src/flow/run/state/usage.ts"
import { agent, project, start, until } from "../run/helpers.ts"
import { MAIN } from "./helpers.ts"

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
