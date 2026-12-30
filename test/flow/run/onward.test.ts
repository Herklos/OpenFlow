// A retry takes up a called flow where it stopped.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { unchanged } from "../../../src/flow/run/items/onward.ts"
import { readRun } from "../../../src/flow/run/index.ts"
import { agent, finished, project, send, start, until } from "./helpers.ts"

const LOW = `version: 1
inputs: { n: { type: string, default: x } }
nodes:
  first: ${agent()}
  second: ${agent()}
  third: ${agent()}
edges: [ first -> second -> third ]
outputs: { said: nodes.third.output.text }
`
const MID = "version: 1\nnodes: { inner: { type: flow, flow: low } }\noutputs: { said: nodes.inner.output.said }\n"
const TOP = `version: 1\nnodes:\n  before: ${agent()}\n  call: { type: flow, flow: mid }\nedges: [ before -> call ]\noutputs: { said: nodes.call.output.said }\n`
const names = (p: { fake: { calls: { node: string }[] } }) => p.fake.calls.map((c) => c.node)

test("a retry goes on in the called flow, two levels down, and each step is asked once", async () => {
  const p = project({ low: LOW, mid: MID, top: TOP })
  p.fake.script = (r, call) => (r.node === "second" && call === 1 ? new Error("broke") : `${r.node} ${call}`)
  const e = await p.engine()
  const id = await start(e, "top")
  const failed = await finished(e, id)
  assert.equal(failed.error!.node, "call")
  await send(e, { type: "retry", run: id })
  const done = await finished(e, id)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(done.outputs, { said: "third 1" })
  assert.deepEqual(names(p), ["before", "first", "second", "second", "third"])
  assert.deepEqual(done.nodes.call!.children, failed.nodes.call!.children)
  assert.equal(e.list().length, 3)
})

test("--all, and a retry from a step before it, start the called flow again", async () => {
  for (const how of [{ all: true }, { node: "before" }]) {
    const p = project({ low: LOW, mid: MID, top: TOP })
    p.fake.script = (r, call) => (r.node === "second" && call === 1 ? new Error("broke") : "ok")
    const e = await p.engine()
    const id = await start(e, "top")
    await finished(e, id)
    await send(e, { type: "retry", run: id, ...how })
    assert.equal((await finished(e, id)).status, "succeeded")
    assert.equal(names(p).filter((n) => n === "first").length, 2, JSON.stringify(how))
  }
})

test("a called flow that was mended since starts again, as the new one", async () => {
  const p = project({ low: LOW, mid: MID.replace("inner", "own"), top: TOP.replace("flow: mid", "flow: low") })
  p.fake.script = (r) => (r.prompt.includes("mended") ? "ok" : r.node === "second" ? new Error("broke") : "ok")
  const e = await p.engine()
  const id = await start(e, "top")
  await finished(e, id)
  p.write(".flows/flows/low.yaml", LOW.replace(`second: ${agent()}`, `second: ${agent().replace(/prompt: [^,}]+/, "prompt: mended")}`))
  await send(e, { type: "retry", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")
  assert.deepEqual(names(p), ["before", "first", "second", "first", "second", "third"])
})

test("each item of a fan-out goes on in its own called run; one whose item is another starts again", async () => {
  const p = project({ low: LOW, top: `version: 1
inputs: { list: { type: json, default: [a, b, c] } }
nodes:
  all: { type: flow, flow: low, for_each: { items: inputs.list, max_parallel: 1 }, inputs: { n: "{{ item }}" } }
` })
  p.fake.script = (r, call) => (r.node === "second" && call > 1 && call < 4 ? new Error("broke") : "ok")
  const e = await p.engine()
  const id = await start(e, "top")
  const failed = await finished(e, id)
  await send(e, { type: "retry", run: id })
  const done = await finished(e, id)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(done.nodes.all!.children, failed.nodes.all!.children)
  assert.equal(names(p).filter((n) => n === "first").length, 3)
  assert.equal(names(p).filter((n) => n === "second").length, 5)
})

test("a run that was cancelled goes on in its called flow, also with a new host", async () => {
  const p = project({ low: LOW, top: TOP.replace("flow: mid", "flow: low") })
  p.fake.script = (r, call) => (r.node === "second" && call === 1 ? "hang" : "ok")
  const e = await p.engine()
  const id = await start(e, "top")
  await until(() => p.fake.held.length === 1)
  await send(e, { type: "cancel", run: id })
  await finished(e, id)
  await e.close()
  const next = await p.engine()
  await send(next, { type: "retry", run: id })
  assert.equal((await finished(next, id)).status, "succeeded")
  assert.deepEqual(names(p), ["before", "first", "second", "second", "third"])
})

test("an answer refused inside a called flow is accepted from the parent", async () => {
  const p = project({ low: LOW.replace(`second: ${agent()}`, `second: ${agent("access: read")}`), mid: MID, top: TOP })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root })
  git("init", "-q"); git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "start")
  p.fake.script = (r) => { if (r.node === "second") p.write("made.txt", "x"); return `${r.node} said` }
  const e = await p.engine()
  const id = await start(e, "top")
  assert.match((await finished(e, id)).error!.message, /files changed/)
  await send(e, { type: "retry", run: id, accept: true })
  const done = await finished(e, id)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(names(p), ["before", "first", "second", "third"])
})

test("a flow is the same when only the names of its models are resolved in the run", async () => {
  const p = project({ x: `version: 1\nnodes: { a: ${agent("model: smart")} }\n` }, "models: { smart: big, other: small }\ntimezone: Europe/Paris\n")
  const e = await p.engine()
  const id = await start(e, "x")
  await finished(e, id)
  const same = () => unchanged({ root: p.root, config: loadConfig(p.root).config, read: (run) => readRun(p.root, run) }, readRun(p.root, id)!)
  assert.ok(same())
  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock } }\nmodels: { smart: huge }\ntimezone: Europe/Paris\n")
  assert.ok(!same())
})

test("what the called flow had sent before it stopped is not sent again; --all would, and asks first", async (t) => {
  let sent = 0
  const service = createServer((_, res) => { sent++; res.end("{}") })
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done))
  t.after(() => { service.closeAllConnections(); service.close() })
  const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}/mail`
  const p = project({ low: `version: 1\nnodes:\n  mail: { type: http, method: POST, url: "${url}" }\n  after: ${agent()}\nedges: [ mail -> after ]\n`, top: "version: 1\nnodes: { call: { type: flow, flow: low } }\n" })
  p.fake.script = (_, call) => (call === 1 ? new Error("broke") : "ok")
  const e = await p.engine()
  const id = await start(e, "top")
  assert.equal((await finished(e, id)).status, "failed")
  const all = await e.apply({ type: "retry", run: id, all: true })
  assert.ok(!all.ok)
  assert.equal(all.error, "resends_writes")
  await send(e, { type: "retry", run: id })
  assert.equal((await finished(e, id)).status, "succeeded")
  assert.equal(sent, 1)
})
