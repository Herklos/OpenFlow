import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { test } from "node:test"
import { errors, parse } from "../def/fixture.ts"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import { MAIN } from "../cli/helpers.ts"
import { project } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"

const FLOW = `
version: 1
nodes:
  talk:
    type: chat
    provider: fake
    prompt: "Ask what is needed."
    options: [ { id: done, label: This is right }, { id: drop, label: Drop it } ]
    output: { type: object, required: [summary], properties: { summary: { type: string } } }
  after: { type: set, values: { s: "{{ nodes.talk.output.summary }}" } }
edges: [ talk -> after ]
`

test("validate explains what a chat cannot take", () => {
  const flow = parse(`
version: 1
nodes:
  talk:
    type: chat
    opens: robot
    options: [ { id: done, requires: [x] } ]
    output: { type: object, properties: { turns: { type: number } } }
    due: soon
    on_interrupt: ask
`)
  const found = errors(flow).join("\n")
  for (const wanted of [/opens/, /prompt/, /chat option takes/, /gives "turns" itself/, /duration such as/, /on_interrupt/]) assert.match(found, wanted)
})

test("a flow test says the lines, ends the conversation and confirms the output", async () => {
  const p = project({ f: FLOW })
  p.write(".flows/tests/f.yaml", `
version: 1
cases:
  - name: said and confirmed
    nodes:
      talk: { says: [I need a report, By Friday], choice: done, output: { summary: a report by Friday } }
    expect: { outputs: { after: { s: a report by Friday } } }
  - name: nothing said
    expect: { status: succeeded }
`)
  const result = await testFlow(p.root, "f", validFlows(p.root))
  assert.deepEqual(result.cases.map((c) => [c.name, c.failure]), [["said and confirmed", undefined], ["nothing said", undefined]])
})

const cli = (cwd: string, args: string[], input = "") => spawnSync(process.execPath, [MAIN, ...args], { cwd, input, encoding: "utf8", timeout: 60_000 })

test("run, say and talk hold one conversation from the terminal", () => {
  const p = project({ f: FLOW.replace("provider: fake", "provider: fake\n    model: m/x") })
  const started = cli(p.root, ["run", "f"])
  assert.equal(started.status, 3, started.stderr)
  assert.match(started.stdout, /talk: Mock question[\s\S]*go on with: openflow talk/)
  const said = cli(p.root, ["say", "last", "a report"])
  assert.equal(said.status, 3, said.stderr)
  assert.match(said.stdout, /you said "a report"/)
  const talked = cli(p.root, ["talk", "last"], "by Friday\n/nonsense\n/done\n/done\n")
  assert.equal(talked.status, 0, talked.stderr + talked.stdout)
  assert.match(talked.stdout, /you: a report[\s\S]*you said "by Friday"[\s\S]*commands: \/done[\s\S]*summary: mock[\s\S]*succeeded/)
  assert.equal(cli(p.root, ["say", "last", "more"]).status, 1)
  const read = cli(p.root, ["talk", "last"])
  assert.equal(read.status, 0, read.stderr)
  assert.match(read.stdout, /you: a report[\s\S]*you: by Friday[\s\S]*this conversation has ended: done\n$/)
  assert.match(cli(p.root, ["log", "last", "talk"]).stderr, /openflow talk r-\S+ talk/)
})

test("with a host already running, say still waits and prints the reply", async (t) => {
  const p = project({ f: FLOW })
  assert.equal(cli(p.root, ["run", "f"]).status, 3)
  const host = spawn(process.execPath, [MAIN, "up", "--port", "0"], { cwd: p.root, stdio: ["ignore", "pipe", "ignore"] })
  t.after(() => host.kill())
  await new Promise<void>((done) => host.stdout.on("data", (d) => { if (String(d).includes("host running")) done() }))
  const said = cli(p.root, ["say", "last", "a report"])
  assert.equal(said.status, 3, said.stderr)
  assert.match(said.stdout, /said to talk[\s\S]*you said "a report"[\s\S]*go on with/)
})

test("the web takes `say` and shows the conversation", async () => {
  const p = project({ f: FLOW })
  assert.equal(cli(p.root, ["run", "f"]).status, 3)
  const web = await serve(p.root)
  const runs = await call(web, "/api/flow/runs")
  const id = runs.json.runs[0].id
  const bad = await call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "say", run: id, node: "talk" } } })
  assert.equal(bad.status, 400)
  const sent = await call(web, "/api/flow/gesture", { method: "POST", body: { gesture: { type: "say", run: id, node: "talk", text: "hello" } } })
  assert.equal(sent.status, 200)
  assert.equal(sent.json.queued, true)
  const shown = await call(web, `/api/flow/runs/${id}`)
  const [chat] = shown.json.run.nodes.talk.chat
  assert.deepEqual([chat.replying, chat.messages.length, chat.messages[0].by], [false, 1, "agent"])
  const needs = await call(web, "/api/flow/needs")
  assert.equal(needs.json.needs[0].request.chat.turns, 1)
})
