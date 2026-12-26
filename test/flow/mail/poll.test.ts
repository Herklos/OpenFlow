import assert from "node:assert/strict"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fileURLToPath } from "node:url"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { createPoller, previewPoll, type PollFiring } from "../../../src/flow/host/poll/poller.ts"
import { pollProblems } from "../../../src/flow/host/poll/problems.ts"
import { project, until } from "../host/helpers.ts"

const SERVER = fileURLToPath(new URL("./fake-mail.ts", import.meta.url))

const config = (base = "") => `version: 1
providers: { m: { type: mock } }
connections:
  mail: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(SERVER)}, box.json] }
${base ? `  desk: { type: http, base_url: "${base}" }\n` : ""}`

const flow = (trigger: string) => `version: 1
inputs: { id: { type: string, required: true }, subject: { type: string } }
triggers:
  - ${trigger}
nodes: { note: { type: set, values: { id: "{{ inputs.id }}" } } }
`
const POLL = `{ type: poll, every: 1m, connection: mail, tool: search, arguments: { folder: inbox }, items: result.messages, key: item.id, when: "!starts_with(item.subject, 'Re:')", inputs: { id: "{{ item.id }}", subject: "{{ item.subject }}" } }`

const mail = (...ids: string[]) => ids.map((id) => ({ id, from: "a@example.test", subject: id.startsWith("r") ? "Re: x" : "x", text: "hi" }))

/** A poller over a project, with a clock of its own and runs that are only noted. */
function rig(t: TestContext, trigger = POLL, base = "") {
  const p = project(t, { triage: flow(trigger) }, config(base))
  const box = (...ids: string[]) => p.write("box.json", JSON.stringify(mail(...ids)))
  box()
  const started: PollFiring[] = []
  let now = Date.parse("2026-03-05T09:00:00Z")
  const make = () => createPoller(p.root, (line) => p.logs.push(line), () => loadConfig(p.root).config)
  let poller = make()
  let broken = false
  const poll = async (minutes = 1) => {
    now += minutes * 60_000
    poller.tick(loadFlows(p.root, loadConfig(p.root).config), new Date(now), async (firing) => {
      if (broken) return { ok: false, error: "closed", message: "gone" }
      started.push(firing)
      return { ok: true, run: firing.run }
    })
    await poller.idle()
    return started.splice(0).map((one) => one.inputs.id)
  }
  return { ...p, box, poll, restart: () => { poller = make() }, die: (value: boolean) => { broken = value }, started }
}

test("the first poll only notes; then each new item starts once, across restarts", async (t) => {
  const r = rig(t)
  r.box("a", "b")
  assert.deepEqual(await r.poll(), [])
  r.box("a", "b", "c", "r1")
  assert.deepEqual(await r.poll(), ["c"])
  r.restart()
  assert.deepEqual(await r.poll(), [])
  r.box("d")
  assert.deepEqual(await r.poll(), ["d"])
  r.box("a", "d")
  assert.deepEqual(await r.poll(), [])
  assert.equal(readFileSync(join(r.root, "box.json.calls"), "utf8").split("\n")[0], 'search {"folder":"inbox"}')
})

test("a host that dies between the save and the start gives the same run id, once", async (t) => {
  const r = rig(t)
  await r.poll()
  r.box("a")
  r.die(true)
  assert.deepEqual(await r.poll(), [])
  const state = JSON.parse(readFileSync(join(r.root, ".flows/state/polls.json"), "utf8")) as { pending: Record<string, unknown> }
  const [waiting] = Object.keys(state.pending)
  assert.ok(waiting)
  r.restart()
  r.die(false)
  assert.deepEqual(await r.poll(), ["a"])
  assert.deepEqual(await r.poll(), [])
})

test("backlog takes what is there, at most `max` a poll, and only so often", async (t) => {
  const r = rig(t, POLL.replace("key: item.id,", "key: item.id, max: 2, backlog: true,"))
  r.box("a", "b", "c")
  assert.deepEqual(await r.poll(), ["a", "b"])
  assert.deepEqual(await r.poll(0.5), [])
  assert.deepEqual(await r.poll(0.5), ["c"])
})

test("a tool that writes is refused, one that says nothing needs `effect: read`, and failures wait longer and are said", async (t) => {
  const r = rig(t, POLL.replace("tool: search", "tool: send"))
  await r.poll()
  assert.match(r.logs.at(-1)!, /says it writes/)
  await r.poll(1)
  assert.equal(r.logs.length, 1, "the second try waits two minutes")
  await r.poll(1)
  await r.poll(4)
  const [problem] = pollProblems(r.root)
  assert.deepEqual([problem!.flow, problem!.connection, problem!.failures], ["triage", "mail", 3])
  assert.ok(!existsSync(join(r.root, "box.json.calls")), "the tool was never called")

  const quiet = rig(t, POLL.replace("tool: search", "tool: mark"))
  await quiet.poll()
  assert.match(quiet.logs.at(-1)!, /does not say that it only reads.*effect: read/)
})

test("an http connection is asked with GET", async (t) => {
  let ids = ["1"]
  const seen: string[] = []
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`)
    res.end(JSON.stringify(ids.map((id) => ({ id }))))
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  t.after(() => new Promise((done) => server.close(done)))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`
  const r = rig(t, `{ type: poll, every: 1m, connection: desk, get: /tickets, query: { status: open }, key: item.id, inputs: { id: "{{ item.id }}" } }`, base)
  await r.poll()
  ids = ["1", "2"]
  assert.deepEqual(await r.poll(), ["2"])
  assert.equal(seen[0], "GET /api/tickets?status=open")
})

test("validate says what is wrong with a poll", (t) => {
  const problems = (trigger: string) => {
    const p = project(t, { triage: flow(trigger) }, config("http://127.0.0.1:9/"))
    return loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.map((one) => `${one.path}: ${one.message}`).join("\n")
  }
  assert.equal(problems(POLL), "")
  assert.match(problems(`{ type: poll, every: 1m, connection: mail, get: /x, key: item.id, inputs: { id: x } }`), /name a `tool`/)
  assert.match(problems(`{ type: poll, connection: desk, get: /x, inputs: { id: "{{ run.id }}" } }`), /every.*required[\s\S]*key.*required[\s\S]*sees only `item`/)
  assert.match(problems(`{ type: poll, every: 1m, connection: desk, get: "/x?since={{ inputs.id }}", key: item, inputs: { id: x } }`), /sends no names/)
})

test("a host starts a run for a new message", async (t) => {
  const p = project(t, { triage: flow(POLL.replace("every: 1m", "every: 1s")) }, config())
  writeFileSync(join(p.root, "box.json"), JSON.stringify(mail("a")))
  await p.host()
  await until(() => readFileSync(join(p.root, ".flows/state/polls.json"), "utf8").includes('"started": true'))
  p.write("box.json", JSON.stringify(mail("a", "b")))
  await until(() => p.runs("triage").length === 1)
  assert.equal(p.runs("triage")[0]!.trigger, "poll")
  assert.equal(p.runs("triage")[0]!.inputs.id, "b")
})

test("a preview lists what would start, and starts and remembers nothing", async (t) => {
  const r = rig(t)
  const look = async () => (await previewPoll(r.root, loadConfig(r.root).config, loadFlows(r.root, loadConfig(r.root).config)[0]!, AbortSignal.timeout(20_000)))[0]!
  r.box("a", "b")
  assert.deepEqual([(await look()).noting, (await look()).start], [true, []])
  assert.equal(existsSync(join(r.root, ".flows/state/polls.json")), false)
  await r.poll()
  r.box("a", "b", "c", "r1")
  const before = readFileSync(join(r.root, ".flows/state/polls.json"), "utf8")
  const found = await look()
  assert.deepEqual([found.items, found.seen, found.start.map((one) => [one.key, one.inputs.id])], [4, 2, [["c", "c"]]])
  assert.equal(readFileSync(join(r.root, ".flows/state/polls.json"), "utf8"), before)
  assert.deepEqual(await r.poll(), ["c"])
})
