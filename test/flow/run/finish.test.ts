// `finish_after`: the call at work is stopped once, and its session is asked for the answer.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlow } from "../../../src/flow/def/index.ts"
import { finishClock } from "../../../src/flow/run/exec/resume.ts"
import { ProviderError, type AgentEvent, type AgentRequest, type AgentResult } from "../../../src/flow/types.ts"
import { nodeDir } from "../../../src/flow/run/journal.ts"
import { Fake, finished, project, start, until, type Reply } from "./helpers.ts"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const flow = (rest: string) => `
version: 1
nodes:
  work: { type: agent, provider: fake, prompt: "do it", ${rest} }
`
const OUT = `output: { type: object, required: [n], properties: { n: { type: number } } }`

test("the call is stopped and the same session asked for the answer, in one attempt", async () => {
  const p = project({ f: flow(`timeout: 1m, finish_after: 30ms, ${OUT}`) })
  p.fake.script = (_, call) => (call === 1 ? "hang" : `{"n": 1}`)
  const e = await p.engine()
  const id = await start(e, "f")
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.work!.output, { n: 1 })
  assert.equal(run.nodes.work!.attempts.length, 1)
  const [first, second] = p.fake.calls
  assert.equal(p.fake.calls.length, 2)
  assert.equal(first!.signal.aborted, true)
  assert.equal(first!.toolless, false)
  assert.equal(second!.session, "s-work")
  assert.equal(second!.toolless, true)
  assert.match(second!.prompt, /nearly up[\s\S]*what you did not get to[\s\S]*## Output[\s\S]*"n"/)
  assert.match(readFileSync(join(nodeDir(p.root, id, "work", 1), "log.txt"), "utf8"), /\[status\] told to finish after 30ms/)
})

test("a bad answer still gets its repair turn, and the call is stopped only once", async () => {
  const p = project({ f: flow(`finish_after: 30ms, ${OUT}`) })
  p.fake.script = (_, call) => (call === 2 ? "no json" : "hang")
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.calls.length === 3)
  await wait(60)
  assert.equal(p.fake.calls[2]!.signal.aborted, false)
  assert.match(p.fake.calls[2]!.prompt, /did not match the output contract/)
  p.fake.release("work", `{"n": 2}`)
  assert.deepEqual((await finished(e, id)).nodes.work!.output, { n: 2 })
})

test("when the finishing turn fails, no other model is given the whole task without tools", async () => {
  const p = project({ f: flow("finish_after: 30ms, model: a/one, fallback_models: [b/two]") })
  p.fake.script = (_, call) => (call === 1 ? "hang" : call === 2 ? new ProviderError("rate_limited", "429", "provider", true) : "done without tools")
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "failed")
  assert.equal(p.fake.calls.length, 2)
})

test("what both calls used counts", async () => {
  class Paid extends Fake {
    override async run(request: AgentRequest, onEvent: (e: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
      const usage = { input_tokens: 10, output_tokens: 1, cost_usd: 0.5 }
      onEvent({ kind: "status", text: "usage", usage })
      return { ...await super.run(request, onEvent, signal), usage }
    }
  }
  const p = project({ f: flow("finish_after: 30ms") })
  const paid = new Paid()
  paid.script = (_, call) => (call === 1 ? "hang" : "done")
  const e = await p.engine({ providers: new Map([["fake", paid]]) })
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.nodes.work!.attempts[0]!.usage!.cost_usd, 1)
  assert.equal(run.nodes.work!.attempts[0]!.usage!.input_tokens, 20)
})

test("with no session known by then, the step just goes on", async () => {
  class Silent extends Fake {
    override run(request: AgentRequest, _: (e: AgentEvent) => void, signal: AbortSignal) {
      return super.run(request, () => {}, signal)
    }
  }
  const p = project({ f: flow("finish_after: 20ms") })
  const silent = new Silent()
  silent.script = () => "hang"
  const e = await p.engine({ providers: new Map([["fake", silent]]) })
  const id = await start(e, "f")
  await until(() => silent.held.length)
  await wait(50)
  assert.equal(silent.calls.length, 1)
  silent.release("work")
  assert.equal((await finished(e, id)).status, "succeeded")
})

test("each item of a fan-out counts from its own start", async () => {
  const p = project({ f: flow(`finish_after: 30ms, access: read, for_each: { items: "[1, 2]", max_parallel: 1 }`) })
  p.fake.script = (_, call) => (call % 2 ? "hang" : "done")
  const e = await p.engine()
  execFileSync("git", ["init", "-q"], { cwd: p.root })
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded")
  assert.equal(p.fake.calls.length, 4)
})

test("timeout still holds for the whole attempt", async () => {
  const p = project({ f: flow("timeout: 10m, finish_after: 20ms") })
  p.fake.script = () => "hang"
  const e = await p.engine()
  const id = await start(e, "f")
  await until(() => p.fake.calls.length === 2)
  await p.clock.advance(600_000)
  assert.equal((await finished(e, id)).nodes.work!.error!.code, "timeout")
})

test("a write under way is waited for, and a person being asked is not work", async () => {
  const never = new AbortController().signal
  const clock = finishClock(20, never)
  let written = () => {}
  let stopped = false
  const call = clock.during(() => true, () => new Promise<void>((r) => { written = r }), (signal) => new Promise<Reply>((resolve, reject) => {
    signal.addEventListener("abort", () => { stopped = true; reject(new Error("aborted")) })
  }))
  await clock.paused(() => wait(50))
  assert.equal(stopped, false)
  await wait(50)
  assert.equal(stopped, false, "the write has not ended")
  written()
  assert.equal(await call, undefined)
  assert.equal(clock.told, true)
  clock.done()
})

test("validate: agent only, shorter than the timeout, and a command without {session} is warned about", () => {
  const p = project({
    long: flow("timeout: 1m, finish_after: 1m"),
    cmd: `
version: 1
nodes:
  work: { type: agent, provider: cmd, prompt: go, finish_after: 1m }
`,
    chat: `
version: 1
nodes:
  talk: { type: chat, provider: fake, prompt: go, finish_after: 1m }
`,
  })
  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock }, cmd: { type: command, command: [true-x], prompt: stdin, result: text } }\n")
  const config = loadConfig(p.root).config
  const problems = (name: string) => loadFlow(p.root, config, name)!.problems.map((x) => `${x.severity} ${x.path}: ${x.message}`).join("\n")
  assert.match(problems("long"), /error nodes\.work\.finish_after: must be shorter than `timeout`/)
  assert.match(problems("cmd"), /warning nodes\.work\.finish_after: does nothing here/)
  assert.match(problems("chat"), /error nodes\.talk\.finish_after: unknown key/)
})
