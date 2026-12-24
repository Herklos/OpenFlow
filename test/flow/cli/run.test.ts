import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { readEvents, readRun } from "../../../src/flow/run/index.ts"
import { ASK, project, SLOW, stop, until } from "./helpers.ts"

const lock = (root: string) => join(root, ".flows", ".lock")

test("run in the foreground waits for a person, and a detached decision is applied by the next host", async (t) => {
  const p = project(t, { ask: ASK })
  const first = p.cli(["run", "ask", "--input", "who=ada", "--title", "greet", "--json"])
  assert.equal(first.code, 3, first.err)
  const result = JSON.parse(first.out)
  assert.equal(result.status, "waiting")
  assert.equal(result.needs[0].node, "ask")
  assert.equal(result.needs[0].request.prompt, "hello ada?")
  assert.match(first.err, /ask waits for a person/)
  assert.equal(readFileSync(lock(p.root), "utf8"), "", "the lock is released")
  assert.match(p.cli(["needs"]).out, new RegExp(`${result.run}  ask  ask`))

  const refused = p.cli(["decide", result.run, "ask", "maybe"])
  assert.equal(refused.code, 1)
  assert.match(refused.err, /choose one of: approve, reject/)
  const queued = p.cli(["decide", result.run, "ask", "approve", "--field", "count=3", "--detach"])
  assert.equal(queued.code, 2, queued.err)
  assert.match(queued.out, /queued for the host \(not applied yet\)/)

  const host = await p.up()
  await until(() => readRun(p.root, result.run)?.status === "succeeded")
  assert.deepEqual(readRun(p.root, result.run)!.outputs, { count: 3 })
  assert.equal(await stop(host.child, "SIGINT"), 0, host.output.text)
  assert.match(p.cli(["status", result.run]).out, /ask\s+succeeded/)
  assert.match(p.cli(["runs", "--status", "succeeded"]).out, new RegExp(`${result.run}\\s+succeeded\\s+ask\\s+greet`))
  assert.equal(p.cli(["verify"]).code, 0)
})

test("exit codes: success, failure, and bad input", (t) => {
  const p = project(t, {
    ok: "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n",
    bad: "version: 1\nnodes:\n  a: { type: script, run: 'echo broke >&2; exit 4', sandbox: false }\n",
    need: "version: 1\ninputs:\n  n: { type: number, required: true }\nnodes:\n  a: { type: set, values: { x: '{{ inputs.n }}' } }\n",
  })
  const ok = p.cli(["run", "ok"])
  assert.equal(ok.code, 0, ok.err)
  assert.match(ok.out, /a succeeded/)
  const bad = p.cli(["run", "bad"])
  assert.equal(bad.code, 1, bad.out)
  const id = /^(r-\S+)/m.exec(bad.out)![1]!
  assert.match(p.cli(["log", id, "a"]).out, /broke/)
  assert.match(p.cli(["run", "need"]).err, /inputs\.n: is required/)
  assert.equal(p.cli(["run", "need", "--input", "n=2"]).code, 0)
  p.write("in.json", '{"n": 5}')
  assert.match(p.cli(["run", "need", "--input-file", "in.json"]).out, /^a: \{"x":5\}$/m)
  assert.match(p.cli(["run", "nothing"]).err, /no flow nothing/)
  assert.equal(p.cli(["run", "ok", "--yes-to-all"]).code, 1)
})

test("two flows run at once under one host, detached runs return at once, and a second host is refused", async (t) => {
  const p = project(t, { one: SLOW, two: SLOW }, [{ delay_ms: 1500 }, { delay_ms: 1500 }])
  const host = await p.up()
  const second = p.cli(["up", "--no-web"])
  assert.equal(second.code, 1)
  assert.match(second.err, new RegExp(`pid ${host.child.pid}\\b`))

  const ids = ["one", "two"].map((flow) => {
    const sent = p.cli(["run", flow, "--detach"])
    assert.equal(sent.code, 0, sent.err)
    return sent.out.trim()
  })
  assert.ok(ids.every((id) => readRun(p.root, id)!.status !== "succeeded"))
  await until(() => ids.every((id) => readRun(p.root, id)?.status === "succeeded"))
  const at = (id: string, type: string) => readEvents(p.root, id).find((e) => e.type === type)!.ts
  assert.ok(at(ids[0]!, "attempt_started") < at(ids[1]!, "attempt_finished"))
  assert.ok(at(ids[1]!, "attempt_started") < at(ids[0]!, "attempt_finished"))

  const followed = p.cli(["run", "one"])
  assert.equal(followed.code, 0, followed.err)
  assert.match(followed.out, /work succeeded/)
  assert.equal(await stop(host.child), 0, host.output.text)
})

test("a host killed with SIGKILL is replaced and the run resumes", async (t) => {
  const p = project(t, { slow: SLOW }, [{ delay_ms: 2000, reply: "done" }])
  const host = await p.up()
  const id = p.cli(["run", "slow", "--detach"]).out.trim()
  await until(() => readRun(p.root, id)?.nodes.work?.status === "running")
  await stop(host.child, "SIGKILL")
  assert.equal(readRun(p.root, id)!.status, "running")
  await p.up()
  await until(() => readRun(p.root, id)?.status === "succeeded")
  assert.ok(readEvents(p.root, id).some((e) => e.type === "node_interrupted"))
})

test("without a host, --detach queues; a malformed inbox file is set aside", async (t) => {
  const p = project(t, { slow: SLOW })
  const queued = p.cli(["run", "slow", "--detach"])
  assert.equal(queued.code, 2)
  const id = queued.out.trim()
  p.write(".flows/inbox/1-bad.json", "{nope")
  p.write(".flows/inbox/2-shape.json", JSON.stringify({ type: "cancel", run: "../../etc" }))
  await p.up()
  const rejected = join(p.root, ".flows", "inbox", "rejected")
  await until(() => readRun(p.root, id)?.status === "succeeded" && existsSync(join(rejected, "2-shape.json.reason")))
  assert.deepEqual(readdirSync(rejected).sort(), ["1-bad.json", "1-bad.json.reason", "2-shape.json", "2-shape.json.reason"])
  assert.match(readFileSync(join(rejected, "1-bad.json.reason"), "utf8"), /not JSON/)
  assert.match(p.cli(["doctor"]).out, /2 rejected files/)
})

test("pause, resume, cancel and retry go through the host", async (t) => {
  const p = project(t, { ask: ASK })
  await p.up()
  const id = p.cli(["run", "ask", "--detach"]).out.trim()
  await until(() => readRun(p.root, id)?.status === "waiting")
  assert.equal(p.cli(["pause", id]).code, 0)
  assert.equal(readRun(p.root, id)!.status, "paused")
  assert.equal(p.cli(["resume", id]).code, 0)
  assert.equal(p.cli(["cancel", id, "--note", "enough"]).code, 0)
  assert.equal(readRun(p.root, id)!.status, "cancelled")
  const again = p.cli(["cancel", id])
  assert.equal(again.code, 1)
  assert.match(again.err, /has finished/)
  assert.equal(p.cli(["retry", id]).code, 0)
  await until(() => readRun(p.root, id)?.status === "waiting")
  assert.match(p.cli(["cancel", "r-nope"]).err, /no run r-nope/)
})
