// Provider suspension: across runs, one question, fallbacks first, lifting it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { list, resume } from "../../../src/flow/run/suspend/index.ts"
import { ProviderError, type AgentRequest } from "../../../src/flow/types.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { finished, project, start } from "../run/helpers.ts"

const flow = (rest = "") => `
version: 1
nodes:
  work: { type: agent, provider: fake, model: xai/big, prompt: go${rest} }
`
const quota = () => new ProviderError("quota", "out of credit", "provider", true)
const broke = (r: AgentRequest) => (r.model?.startsWith("xai/") ? quota() : "ok")

test("three account errors in a row, across runs, suspend; runs wait, and lifting it lets them all go on", async () => {
  const p = project({ f: flow() })
  p.fake.script = broke
  const e = await p.engine()
  for (const expected of ["failed", "failed"]) assert.equal((await finished(e, await start(e, "f"))).status, expected)
  assert.deepEqual(list(p.root), [])
  const third = await start(e, "f")
  assert.equal((await finished(e, third)).status, "paused")
  assert.deepEqual(list(p.root).map((s) => [s.provider, s.code, s.run]), [["xai", "quota", third]])
  const fourth = await start(e, "f")
  const waiting = await finished(e, fourth)
  assert.equal(waiting.status, "paused")
  assert.deepEqual(waiting.pause!.providers, ["xai"])
  assert.match(waiting.pause!.message!, /openflow providers resume xai/)
  assert.equal(p.fake.calls.length, 3)

  p.fake.script = () => "ok"
  resume(p.root, "xai")
  e.release()
  for (const id of [third, fourth]) assert.equal((await finished(e, id)).status, "succeeded")
})

test("a sign-in error suspends at once, and a fallback model of another provider is used", async () => {
  const p = project({ f: flow(", fallback_models: [openai/small]") })
  p.fake.script = (r) => (r.model === "xai/big" ? new ProviderError("auth", "sign in again", "provider", false) : "ok")
  const e = await p.engine()
  for (let n = 0; n < 2; n++) assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")
  assert.deepEqual(p.fake.calls.map((c) => c.model), ["xai/big", "openai/small", "openai/small"])
  assert.equal(list(p.root)[0]!.provider, "xai")
})

test("needs asks once, providers shows it, providers resume lifts it", (t) => {
  const auth = { fail: { code: "auth", message: "sign in again", kind: "provider" } }
  const p = cliProject(t, { f: "version: 1\nnodes:\n  work: { type: agent, provider: mock, prompt: go }\n" }, [auth])
  const first = p.cli(["run", "f"])
  assert.equal(first.code, 3)
  assert.match(first.out, /lift with: openflow providers resume mock/)
  p.cli(["run", "f"])
  const needs = p.cli(["needs"]).out
  assert.match(needs, /provider mock is suspended and 2 runs wait/)
  assert.equal(needs.match(/providers resume mock/g)!.length, 1)
  assert.match(p.cli(["providers"]).out, /mock +mock +\(default\) {2}suspended since .*sign in again/)
  assert.match(p.cli(["providers", "resume", "other"]).err, /other is not suspended: suspended now: mock/)
  assert.match(p.cli(["providers", "resume", "mock"]).out, /mock is in use again[\s\S]*lets 2 runs go on/)
  // Every process reads the mock script anew: the sign-in "works" now.
  p.write("mock.json", "[]")
  assert.match(p.cli(["resume", "last"]).out, /succeeded/)
  assert.match(p.cli(["providers", "resume", "mock"]).err, /no provider is suspended/)
})
