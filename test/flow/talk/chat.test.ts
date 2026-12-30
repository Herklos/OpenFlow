import assert from "node:assert/strict"
import { test } from "node:test"
import { readEvents } from "../../../src/flow/run/index.ts"
import type { RunState } from "../../../src/flow/types.ts"
import { project, send, start, until, type Fake } from "../run/helpers.ts"

const CHAT = `
version: 1
inputs: { name: { type: string, default: Ada } }
nodes:
  talk:
    type: chat
    provider: fake
    prompt: "Find out what {{ inputs.name }} needs."
    options: [ { id: done, label: This is right }, { id: drop, label: Drop it } ]
  after: { type: set, values: { turns: "{{ nodes.talk.output.turns }}", choice: "{{ nodes.talk.output.choice }}", said: "{{ len(nodes.talk.messages) }}" } }
edges: [ talk -> after ]
`

const flow = (extra: string) => CHAT.replace("    options:", `${extra}\n    options:`)
const chat = (run: RunState, index?: number) => run.nodes.talk!.chat!.find((c) => c.index === index)!
const texts = (run: RunState, index?: number) => chat(run, index).messages.map((m) => `${m.by}: ${m.text}`)
const numbered = (fake: Fake) => (fake.script = (_, call) => `reply ${call}`)
const say = (run: string, text: string, node = "talk", index?: number) => ({ type: "say" as const, run, node, text, ...(index === undefined ? {} : { index }) })
const decide = (run: string, choice: string, node = "talk") => ({ type: "decide" as const, run, node, choice })

test("the agent opens, the person answers in the same session and ends it", async () => {
  const p = project({ f: CHAT })
  numbered(p.fake)
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  let run = engine.get(id)!
  assert.equal(run.status, "waiting")
  assert.equal(engine.needs()[0]!.request.prompt, "reply 1")
  assert.match(p.fake.calls[0]!.prompt, /Find out what Ada needs[\s\S]*conversation with a person[\s\S]*Open the conversation/)
  await send(engine, say(id, "A {{ inputs.name }} report"))
  await engine.idle(id)
  // Nothing of the person passes through the templates, and a continued session is told the new words only.
  assert.equal(p.fake.calls[1]!.prompt, "A {{ inputs.name }} report")
  assert.equal(p.fake.calls[1]!.session, "s-talk")
  await send(engine, decide(id, "done"))
  await engine.idle(id)
  run = engine.get(id)!
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.talk!.output, { choice: "done", turns: 2 })
  assert.deepEqual(run.nodes.after!.output, { turns: 2, choice: "done", said: 3 })
  assert.deepEqual(readEvents(p.root, id).filter((e) => e.type === "chat_message").map((e) => e.data.by), ["agent", "person", "agent"])
})

test("what is said while the agent replies is kept, in order, for its next turn", async () => {
  const p = project({ f: flow("    opens: person") })
  p.fake.script = () => "hang"
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.equal(p.fake.calls.length, 0)
  await send(engine, say(id, "one"))
  await until(() => p.fake.held.length)
  assert.equal(chat(engine.get(id)!).replying, true)
  await send(engine, say(id, "two"))
  await send(engine, say(id, "three"))
  const early = await engine.apply(decide(id, "done"))
  assert.equal(!early.ok && early.error, "busy")
  p.fake.release("talk", "first answer")
  await until(() => p.fake.held.length)
  assert.equal(p.fake.calls[1]!.prompt, "two\n\nthree")
  p.fake.release("talk", "second answer")
  await engine.idle(id)
  assert.deepEqual(texts(engine.get(id)!), ["person: one", "agent: first answer", "person: two", "person: three", "agent: second answer"])
})

test("a restart in the middle loses nothing, and cancelling stops the reply", async () => {
  const p = project({ f: CHAT })
  numbered(p.fake)
  let engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  p.fake.script = () => "hang"
  await send(engine, say(id, "one"))
  await until(() => p.fake.held.length)
  await send(engine, say(id, "two"))
  await engine.close()
  p.fake.held = []
  engine = await p.engine()
  await until(() => p.fake.held.length)
  assert.match(p.fake.calls.at(-1)!.prompt, /one[\s\S]*two/)
  p.fake.release("talk", "back")
  await engine.idle(id)
  await engine.close()
  engine = await p.engine()
  assert.deepEqual(texts(engine.get(id)!), ["agent: reply 1", "person: one", "person: two", "agent: back"])
  assert.equal(engine.needs()[0]!.request.prompt, "back")
  await send(engine, say(id, "three"))
  await until(() => p.fake.held.length)
  const { signal } = p.fake.held.at(-1)!
  await send(engine, { type: "cancel", run: id })
  assert.equal(signal.aborted, true)
  assert.equal(engine.get(id)!.status, "cancelled")
  assert.equal(chat(engine.get(id)!).replying, false)
})

test("a lost session is replayed from the journal", async () => {
  const p = project({ f: CHAT })
  const { ProviderError } = await import("../../../src/flow/types.ts")
  p.fake.script = (request) => (request.session ? new ProviderError("gone", "no such session") : "hi")
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  await send(engine, say(id, "one"))
  await engine.idle(id)
  const last = p.fake.calls.at(-1)!
  assert.equal(last.session, undefined)
  assert.match(last.prompt, /Find out what Ada needs[\s\S]*The conversation so far[\s\S]*hi[\s\S]*one/)
  assert.deepEqual(texts(engine.get(id)!), ["agent: hi", "person: one", "agent: hi"])
})

test("a reply that fails leaves the conversation open; say and retry try again", async () => {
  const p = project({ f: flow("    retry: { max: 1, delay: 1s }") })
  p.fake.script = () => new Error("no network")
  const engine = await p.engine()
  const id = await start(engine, "f")
  await until(() => p.fake.calls.length === 1 && p.clock.timers.size)
  await p.clock.advance(1000)
  await engine.idle(id)
  let run = engine.get(id)!
  assert.equal(p.fake.calls.length, 2)
  assert.equal(run.status, "waiting")
  assert.equal(engine.needs()[0]!.request.chat!.error, "no network")
  assert.equal(chat(run).error!.message, "no network")
  p.fake.script = () => "here now"
  await send(engine, { type: "retry", run: id })
  await engine.idle(id)
  assert.deepEqual(texts(engine.get(id)!), ["agent: here now"])
  p.fake.script = () => new Error("again")
  await send(engine, say(id, "hello"))
  await until(() => p.fake.calls.length === 4 && p.clock.timers.size)
  await p.clock.advance(1000)
  await engine.idle(id)
  p.fake.script = () => "fine"
  await send(engine, say(id, "still there?"))
  await engine.idle(id)
  run = engine.get(id)!
  assert.deepEqual(texts(run), ["agent: here now", "person: hello", "person: still there?", "agent: fine"])
  assert.equal(chat(run).error, undefined)
})

test("max_turns ends the replies and leaves the person to choose", async () => {
  const p = project({ f: flow("    max_turns: 1") })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.equal(engine.needs()[0]!.request.chat!.full, true)
  const refused = await engine.apply(say(id, "more"))
  assert.equal(!refused.ok && refused.error, "turns_exhausted")
  await send(engine, decide(id, "drop"))
  await engine.idle(id)
  assert.deepEqual(engine.get(id)!.nodes.talk!.output, { choice: "drop", turns: 1 })
})

test("a result can be put right after the last reply", async () => {
  const p = project({ f: flow("    max_turns: 1\n    output: { type: object, required: [summary], properties: { summary: { type: string } } }") })
  let written = 0
  p.fake.script = (request) => (request.prompt.includes("## Output") ? JSON.stringify({ summary: `draft ${++written}` }) : "ok")
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.equal((await engine.apply(say(id, "more"))).ok, false)
  await send(engine, decide(id, "drop"))
  await engine.idle(id)
  assert.match(engine.needs()[0]!.request.prompt, /draft 1\nConfirm it with a choice, or say what to change/)
  await send(engine, say(id, "shorter"))
  await engine.idle(id)
  const run = engine.get(id)!
  assert.deepEqual([chat(run).draft, chat(run).ending!.choice, chat(run).turns, chat(run).wrong], [{ summary: "draft 2" }, "drop", 1, undefined])
  assert.match(p.fake.calls.at(-1)!.prompt, /shorter[\s\S]*asked for the change in their last message: \{"summary":"draft 1"\}/)
  await send(engine, decide(id, "drop"))
  await engine.idle(id)
  assert.deepEqual(engine.get(id)!.nodes.talk!.output, { summary: "draft 2", choice: "drop", turns: 1 })
})

test("with an output, the agent writes it and the person confirms or goes on", async () => {
  const p = project({ f: flow("    output: { type: object, required: [summary], properties: { summary: { type: string } } }") })
  let written = 0
  p.fake.script = (request) => (request.prompt.includes("## Output") ? JSON.stringify({ summary: `draft ${++written}` }) : "ok")
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  await send(engine, decide(id, "done"))
  await engine.idle(id)
  let run = engine.get(id)!
  assert.deepEqual(chat(run).draft, { summary: "draft 1" })
  assert.equal(engine.needs()[0]!.request.chat!.choice, "done")
  assert.match(engine.needs()[0]!.request.prompt, /summary: draft 1/)
  await send(engine, say(id, "shorter"))
  await engine.idle(id)
  assert.equal(chat(engine.get(id)!).draft, undefined)
  await send(engine, decide(id, "done"))
  await engine.idle(id)
  await send(engine, decide(id, "done"))
  await engine.idle(id)
  run = engine.get(id)!
  assert.equal(run.status, "succeeded")
  assert.deepEqual(run.nodes.talk!.output, { summary: "draft 2", choice: "done", turns: 2 })
})

test("items of a fan-out are addressed by index, and each has its own messages", async () => {
  const p = project({ f: flow('    for_each: "[\'a\', \'b\']"') })
  p.fake.script = () => "hello"
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  assert.equal(engine.needs().length, 2)
  const unnamed = await engine.apply(say(id, "x"))
  assert.match(!unnamed.ok ? unnamed.message : "", /--index/)
  await send(engine, say(id, "for b", "talk", 1))
  await engine.idle(id)
  assert.deepEqual(texts(engine.get(id)!, 0), ["agent: hello"])
  assert.deepEqual(texts(engine.get(id)!, 1), ["agent: hello", "person: for b", "agent: hello"])
  await send(engine, { ...decide(id, "done"), index: 0 })
  await engine.idle(id)
  assert.deepEqual([chat(engine.get(id)!, 0).done, chat(engine.get(id)!, 1).done], [true, undefined])
  await send(engine, { ...decide(id, "done"), index: 1 })
  await engine.idle(id)
  assert.deepEqual(engine.get(id)!.nodes.talk!.output, [{ choice: "done", turns: 1 }, { choice: "done", turns: 2 }])
})

test("a budget pauses a conversation as it does an agent node, and nothing said is lost", async () => {
  const p = project({ f: CHAT.replace("nodes:", "budget: { tokens: 10 }\nnodes:") })
  p.fake.script = () => "hi"
  const real = p.fake.run.bind(p.fake)
  p.fake.run = async (...args) => ({ ...(await real(...args)), usage: { input_tokens: 20, output_tokens: 0 } })
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  await send(engine, say(id, "one"))
  await engine.idle(id)
  assert.equal(engine.get(id)!.status, "paused")
  assert.equal(p.fake.calls.length, 1)
  await send(engine, { type: "resume", run: id })
  await engine.idle(id)
  assert.deepEqual(texts(engine.get(id)!), ["agent: hi", "person: one", "agent: hi"])
  assert.equal(engine.get(id)!.usage.input_tokens, 40)
})

test("a chat of a subflow is answered on its own run and gives the parent its output", async () => {
  const p = project({ f: "version: 1\nnodes:\n  sub: { type: flow, flow: child }\n", child: CHAT })
  p.fake.script = () => "hello"
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const need = engine.needs()[0]!
  assert.notEqual(need.run, id)
  await send(engine, say(need.run, "hi"))
  await engine.idle(id)
  await send(engine, decide(need.run, "done"))
  await engine.idle(id)
  assert.equal(engine.get(id)!.status, "succeeded")
})

test("due and remind count from the first question", async () => {
  const p = project({ f: flow("    due: 2d\n    remind: 1d\n    assignee: ada") })
  p.fake.script = () => "hi"
  const engine = await p.engine()
  const id = await start(engine, "f")
  await engine.idle(id)
  const { due } = engine.needs()[0]!.request
  assert.equal(engine.needs()[0]!.request.assignee, "ada")
  await p.clock.advance(86_400_000)
  assert.equal(readEvents(p.root, id).filter((e) => e.type === "node_reminded").length, 1)
  await send(engine, say(id, "one"))
  await engine.idle(id)
  assert.equal(engine.needs()[0]!.request.due, due)
  await p.clock.advance(86_400_000 * 2)
  assert.equal(readEvents(p.root, id).filter((e) => e.type === "node_reminded").length, 1)
})
