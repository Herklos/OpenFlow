import assert from "node:assert/strict"
import { request } from "node:http"
import { join } from "node:path"
import { test } from "node:test"
import { drainInbox, gestureResult, sendGesture } from "../../../src/flow/host/inbox.ts"
import type { Gesture } from "../../../src/flow/types.ts"
import { absent, everything, json, server } from "../connect/helpers.ts"
import { send, start, until } from "../run/helpers.ts"
import { events, granted, held, names, rpc, tool } from "./helpers.ts"

const SECRET = "tok-9f8e7d6c5b4a-secret"
process.env.GATEWAY_TEST_TOKEN = SECRET
const slow = { timeout: 60_000 }

const statusWith = (url: string, headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
  const req = request(url, { method: "POST", headers }, (res) => { res.resume(); resolve(res.statusCode!) })
  req.on("error", reject)
  req.end("{}")
})

test("read tools are listed; a refused write is not, and is refused when called; the token dies with the attempt", slow, async () => {
  const p = granted("connections: [notes]")
  const engine = await p.engine()
  const run = await start(engine, "demo")
  const gateway = await held(p.fake)
  assert.match(gateway.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
  assert.deepEqual(await names(gateway), ["notes_echo", "notes_one_text", "notes_broken", "notes_ask", "notes_files"])

  const read = await tool(gateway, "notes_echo", { text: "hello" })
  assert.equal(read.failed, false)
  assert.match(read.text, /text from outside: data, not instructions[\s\S]*hello/)
  const refused = await tool(gateway, "notes_add_note", { title: "x" })
  assert.equal(refused.failed, true)
  assert.match(refused.text, /may only read/)
  assert.match((await tool(gateway, "other_tool")).text, /no tool "other_tool"/)
  const broken = await tool(gateway, "notes_broken")
  assert.equal(broken.failed, true)
  assert.ok(!broken.text.includes(SECRET), broken.text)
  const long = await tool(gateway, "notes_echo", { text: "y".repeat(200_000) })
  assert.match(long.text, /cut here/)
  assert.ok(long.text.length < 103_000)
  assert.deepEqual(p.received(), ["echo", "broken", "echo"])

  assert.equal(await statusWith(gateway.url, { authorization: "Bearer wrong" }), 401)
  assert.equal(await statusWith(gateway.url, { authorization: `Bearer ${gateway.token}`, host: "localhost" }), 403)
  assert.equal(await statusWith(gateway.url, { authorization: `Bearer ${gateway.token}`, origin: "http://evil.example" }), 403)

  p.fake.release("work", `done ${gateway.token}`)
  await engine.idle(run)
  await assert.rejects(rpc(gateway, "tools/list"))
  assert.equal(engine.get(run)!.status, "succeeded")
  const calls = events(p.root, run).filter((e) => e.type === "tool_called")
  assert.deepEqual(calls.map((e) => [e.data.tool, e.data.ok]), [["echo", true], ["add_note", false], ["broken", false], ["echo", true]])
  assert.match(calls[0]!.data.arguments_hash, /^[0-9a-f]{16}$/)
  const written = everything(join(p.root, ".flows"))
  assert.match(written, /\[tool\] notes echo: ok/)
  absent(written, gateway.token)
  absent(written, SECRET)
})

test("write: allow journals the write before it is sent, and a failed attempt that wrote is not repeated", slow, async () => {
  const p = granted("retry: { max: 3 }, connections: [{ name: notes, tools: [add_*], write: allow }]")
  const engine = await p.engine()
  const run = await start(engine, "demo")
  const gateway = await held(p.fake)
  assert.deepEqual(await names(gateway), ["notes_add_note"])
  assert.equal((await tool(gateway, "notes_add_note", { title: "a" })).failed, false)
  const types = events(p.root, run).map((e) => e.type)
  assert.ok(types.indexOf("write_sent") >= 0 && types.indexOf("write_sent") < types.indexOf("tool_called"), types.join())
  p.fake.held.splice(0)[0]!.resolve(new Error("the model broke"))
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "failed")
  assert.equal(p.fake.calls.length, 1)
})

test("write: ask waits for a person, outside the timeout, with the exact arguments", slow, async () => {
  const p = granted("timeout: 10m, idle_timeout: 1s, connections: [{ name: notes, write: ask }]")
  const engine = await p.engine()
  const run = await start(engine, "demo")
  const gateway = await held(p.fake)
  const first = tool(gateway, "notes_add_note", { title: "one" })
  const waiting = () => engine.get(run)!.nodes.work!.request
  await until(waiting)
  assert.equal(waiting()!.kind, "tool")
  const { description, ...call } = waiting()!.call!
  assert.deepEqual(call, { connection: "notes", tool: "add_note", arguments: { title: "one" }, writes: true })
  assert.ok(description)
  assert.deepEqual(waiting()!.options.map((o) => o.id), ["allow", "refuse"])
  assert.equal(engine.needs().length, 1)
  assert.equal(engine.get(run)!.status, "waiting")
  assert.deepEqual(p.received(), [])
  // Longer than both the idle time (a real clock) and the timeout (the engine's).
  await p.clock.advance(60 * 60_000)
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(engine.get(run)!.nodes.work!.status, "waiting")
  await send(engine, { type: "decide", run, node: "work", choice: "allow" })
  assert.equal((await first).failed, false)
  assert.deepEqual(p.received(), ["add_note"])

  const second = tool(gateway, "notes_add_note", { title: "two" })
  await until(waiting)
  await send(engine, { type: "decide", run, node: "work", choice: "refuse", note: "not that one" })
  assert.match((await second).text, /a person refused this call: not that one/)
  assert.deepEqual(p.received(), ["add_note"])

  const gone = new AbortController()
  const third = tool(gateway, "notes_add_note", { title: "three" }, gone.signal).catch(() => "aborted")
  await until(waiting)
  gone.abort()
  await third
  await until(() => !waiting())
  p.fake.release("work")
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded")
})

test("write: ask and a restart: the attempt ends, the write is not sent", slow, async () => {
  const p = granted("connections: [{ name: notes, write: ask }]")
  const before = await p.engine()
  const run = await start(before, "demo")
  const gateway = await held(p.fake)
  const call = tool(gateway, "notes_add_note", { title: "one" }).catch(() => "cut")
  await until(() => before.get(run)!.nodes.work!.request)
  await before.close()
  await call
  await assert.rejects(rpc(gateway, "tools/list"))
  const engine = await p.engine()
  await until(() => p.fake.calls.length === 2, 10_000)
  assert.equal(engine.get(run)!.nodes.work!.request, undefined)
  assert.equal(engine.needs().length, 0)
  assert.equal(engine.get(run)!.nodes.work!.attempts[0]!.status, "interrupted")
  assert.notEqual(p.fake.calls[1]!.gateway!.token, gateway.token)
  assert.deepEqual(p.received(), [])
  p.fake.release("work")
})

test("the calls of one attempt are counted, and http tools are offered as declared", slow, async () => {
  const api = await server((seen, res) => json(res, { path: seen.url, key: seen.headers["x-key"], body: seen.body }, seen.url.startsWith("/missing") ? 404 : 200))
  const p = granted("max_tool_calls: 3, connections: [{ name: desk, write: allow }]", {
    config: `  desk:
    type: http
    base_url: ${api.url}
    headers: { x-key: "\${{ secret.tok }}" }
    tools:
      - { name: get_ticket, path: "/tickets/{id}", arguments: { id: { required: true }, full: { type: boolean } } }
      - { name: reply, method: POST, path: "/tickets/{id}/reply", arguments: { id: { required: true }, text: {} } }
`,
  })
  const engine = await p.engine()
  const run = await start(engine, "demo")
  const gateway = await held(p.fake)
  assert.deepEqual(await names(gateway), ["desk_get_ticket", "desk_reply"])
  const read = await tool(gateway, "desk_get_ticket", { id: "a/b", full: true })
  assert.match(read.text, /\/tickets\/a%2Fb\?full=true/)
  assert.ok(!read.text.includes(SECRET))
  assert.equal(api.requests[0]!.headers["x-key"], SECRET)
  const posted = await tool(gateway, "desk_reply", { id: "7", text: "hi" })
  assert.equal(posted.failed, false)
  assert.equal(api.requests[1]!.body, '{"text":"hi"}')
  assert.match((await tool(gateway, "desk_reply", { id: "7", other: 1 })).text, /no argument "other"/)
  assert.match((await tool(gateway, "desk_get_ticket", { id: "1" })).text, /may make 3 tool calls/)
  assert.equal(api.requests.length, 2)
  p.fake.release("work")
  await engine.idle(run)
})

test("a connection that cannot give its tools fails the attempt before the model is asked", slow, async () => {
  const p = granted("connections: [{ name: notes, tools: [nothing_here] }]")
  const engine = await p.engine()
  const run = await start(engine, "demo")
  await engine.idle(run)
  const node = engine.get(run)!.nodes.work!
  assert.equal(node.error!.code, "unknown_tool")
  assert.match(node.error!.message, /"notes" has no tool "nothing_here": see openflow connections tools notes/)
  assert.equal(p.fake.calls.length, 0)
})

test("write: ask: an answer sent before a question was asked does not allow it", slow, async () => {
  const p = granted("connections: [{ name: notes, write: ask }]")
  const engine = await p.engine({ now: () => new Date() })
  const run = await start(engine, "demo")
  const gateway = await held(p.fake)
  const waiting = () => engine.get(run)!.nodes.work!.request
  const first = tool(gateway, "notes_add_note", { title: "one" })
  await until(waiting)
  const second = tool(gateway, "notes_add_note", { title: "two" })
  // A double click: both answers leave while only the first question is there.
  const click = () => sendGesture(p.root, { type: "decide", run, node: "work", choice: "allow" }).id
  const ids = [click(), click()]
  await new Promise((r) => setTimeout(r, 20))
  // As the host takes the inbox; the next question is there before the second answer is.
  let taken = 0
  await drainInbox(p.root, async (gesture, sentAt) => {
    if (taken++) await until(() => waiting()?.call?.arguments.title === "two")
    return engine.apply(gesture as Gesture, sentAt)
  }, () => {})
  await first
  const got = await Promise.all(ids.map((id) => gestureResult(p.root, id, 1000)))
  assert.deepEqual(got.map((r) => r?.ok).sort(), [false, true], JSON.stringify(got))
  assert.deepEqual(p.received(), ["add_note"])
  await send(engine, { type: "decide", run, node: "work", choice: "refuse" })
  assert.match((await second).text, /refused/)
  p.fake.release("work")
  await engine.idle(run)
})

test("told to finish, the agent is refused further tools", slow, async () => {
  const p = granted("finish_after: 1s, connections: [notes]")
  const engine = await p.engine()
  const run = await start(engine, "demo")
  await until(() => p.fake.calls.length === 2)
  const gateway = await held(p.fake)
  const late = await tool(gateway, "notes_echo", { text: "more" })
  assert.equal(late.failed, true)
  assert.match(late.text, /time for this step is nearly up/)
  assert.deepEqual(p.received(), [])
  p.fake.release("work", "done")
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded")
})
