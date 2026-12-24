// A conversation whose agent has connections and knowledge.
import assert from "node:assert/strict"
import { test } from "node:test"
import type { RunState } from "../../../src/flow/types.ts"
import { granted, held, tool } from "../gateway/helpers.ts"
import { send, until } from "../run/helpers.ts"

process.env.GATEWAY_TEST_TOKEN = "test-token-value"

const CHAT = `version: 1
nodes:
  talk:
    type: chat
    provider: fake
    prompt: Help with the handbook.
    knowledge: [handbook]
    connections: [{ name: notes, write: ask }]
`
const slow = { timeout: 30_000 }
const made = () => {
  const p = granted("connections: [notes]", { config: "knowledge: { handbook: { paths: [\"docs/*.md\"] } }\n", flows: { talk: CHAT } })
  p.write("docs/leave.md", "# Leave\n\nAsk for leave two weeks ahead in the handbook.\n")
  return p
}
const texts = (run: RunState) => run.nodes.talk!.chat![0]!.messages.map((m) => `${m.by}: ${m.text}`)

test("a write asked about in the middle of a reply waits, and what is said meanwhile is kept", slow, async () => {
  const p = made()
  const engine = await p.engine()
  const started = await engine.apply({ type: "start", flow: "talk", inputs: {} })
  assert.ok(started.ok, JSON.stringify(started))
  const run = (started as { run: string }).run
  const gateway = await held(p.fake)
  assert.match(p.fake.calls[0]!.prompt, /two weeks ahead/)
  const answer = tool(gateway, "notes_add_note", { text: "hello" })
  await until(() => engine.needs().length)
  const call = engine.needs()[0]!.request.call!
  assert.equal(call.writes, true)
  assert.ok(call.description)
  await send(engine, { type: "say", run, node: "talk", text: "and tell me why" })
  assert.equal(engine.needs()[0]!.request.kind, "tool")
  assert.equal(engine.get(run)!.nodes.talk!.chat![0]!.replying, true)
  await send(engine, { type: "decide", run, node: "talk", choice: "allow" })
  assert.equal((await answer).failed, false)
  assert.equal(p.received().length, 1)
  assert.equal(engine.get(run)!.nodes.talk!.chat![0]!.done, undefined)
  p.fake.release("talk", "noted")
  await until(() => p.fake.calls.length === 2 && p.fake.held.length)
  assert.equal(p.fake.calls[1]!.prompt, "and tell me why")
  p.fake.release("talk", "because")
  await engine.idle(run)
  assert.deepEqual(texts(engine.get(run)!), ["agent: noted", "person: and tell me why", "agent: because"])
  await send(engine, { type: "decide", run, node: "talk", choice: "done" })
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded")
})

test("a restart while the write is asked about does not send it, and the reply is made again", slow, async () => {
  const p = made()
  let engine = await p.engine()
  const run = ((await engine.apply({ type: "start", flow: "talk", inputs: {} })) as { run: string }).run
  const gateway = await held(p.fake)
  const lost = tool(gateway, "notes_add_note", { text: "hello" }).catch(() => undefined)
  await until(() => engine.needs().length)
  await send(engine, { type: "say", run, node: "talk", text: "still there?" })
  await engine.close()
  await lost
  assert.equal(p.received().length, 0)
  p.fake.held = []
  engine = await p.engine()
  await held(p.fake, 2)
  assert.equal(engine.needs().length, 0)
  p.fake.release("talk", "again")
  await engine.idle(run)
  assert.equal(engine.get(run)!.nodes.talk!.status, "waiting")
  assert.equal(texts(engine.get(run)!).filter((t) => t === "person: still there?").length, 1)
})
