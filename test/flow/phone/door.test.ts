import assert from "node:assert/strict"
import { mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { gestureResult } from "../../../src/flow/host/index.ts"
import { readEvents, readRun } from "../../../src/flow/run/index.ts"
import { changePhones, confirmPhone, newCode, readPhones, removePhone, UNUSED_MS } from "../../../src/flow/phone/store.ts"
import { start } from "../run/helpers.ts"
import { Authenticator, HOST, setup, type Twist } from "./helpers.ts"

test("only the private address, its login and this page are served", async () => {
  const s = await setup()
  const { cookie } = await s.pair()
  assert.equal((await s.call("/api/questions", { cookie })).status, 200)
  for (const headers of [{ host: `127.0.0.1:${s.port}` }, { host: "evil.example" }, { "tailscale-user-login": undefined }, { "tailscale-user-login": "other@example.test" }]) {
    for (const path of ["/", "/api/me", "/api/questions"]) assert.equal((await s.call(path, { cookie, headers })).status, 403, JSON.stringify(headers))
  }
  for (const headers of [{ origin: undefined }, { origin: "https://evil.example" }, { origin: `http://${HOST}` }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await s.call("/api/forget", { cookie, body: {}, headers })).status, 403, JSON.stringify(headers))
  }
  assert.equal((await s.call("/api/questions", { cookie, headers: { "sec-fetch-site": "cross-site" } })).status, 403)
  for (const path of ["/api/flow/info", "/api/flow/gesture", "/hook/x", "/calendar/x", "/../x", "/api/runs"]) assert.equal((await s.call(path, { cookie })).status, 404, path)
  assert.equal((await s.call("/api/questions", { cookie, method: "DELETE" })).status, 405)
  const page = await s.call("/")
  assert.equal(page.status, 200)
  assert.match(String(page.headers["content-security-policy"]), /default-src 'self'.*frame-ancestors 'none'/)
})

test("nothing is told without a pairing, and before the desk says yes", async () => {
  const s = await setup()
  const paths = ["/api/me", "/api/questions", "/api/file?question=x&n=0"]
  const posts = ["/api/answer/begin", "/api/answer/finish", "/api/push", "/api/forget"]
  const shut = async (cookie?: string) => {
    for (const path of paths.slice(cookie === undefined ? 0 : 1)) assert.equal((await s.call(path, { cookie })).status, 401, path)
    for (const path of posts) assert.equal((await s.call(path, { cookie, body: {} })).status, 401, path)
  }
  await shut()
  const { cookie, id, number } = await s.pair(false)
  await shut(cookie)
  assert.deepEqual((await s.call("/api/me", { cookie })).json, { status: "pending", name: "Test phone", number })
  assert.ok(confirmPhone(s.root, id))
  assert.equal((await s.call("/api/questions", { cookie })).status, 200)
  removePhone(s.root, id)
  assert.equal((await s.call("/api/questions", { cookie })).status, 401)
})

test("a code works once, for two minutes, and ends after five wrong ones", async () => {
  let time = Date.now()
  const s = await setup({}, () => time)
  const begin = (code: string) => s.call("/api/pair/begin", { body: { code } }).then((r) => r.status)
  assert.equal(await begin("ABCD-EFGH"), 403)
  let code = newCode(s.root, time)
  assert.equal(await begin(code), 200)
  assert.equal(await begin(code), 403)
  code = newCode(s.root, time)
  time += 121_000
  assert.equal(await begin(code), 403)
  code = newCode(s.root, time)
  for (let i = 0; i < 5; i++) assert.equal(await begin(code === "2222-2222" ? "3333-3333" : "2222-2222"), 403)
  assert.equal(await begin(code), 403)
  time += 61_000
  code = newCode(s.root, time)
  for (let i = 0; i < 10; i++) await begin("")
  assert.equal(await begin(code), 429)
  assert.doesNotMatch(JSON.stringify(readPhones(s.root)), new RegExp(code))
})

test("a phone not confirmed or not used for a month is out", async () => {
  let time = Date.now()
  const s = await setup({}, () => time)
  const late = await s.pair(false)
  time += 121_000
  assert.equal(confirmPhone(s.root, late.id, time), false)
  const { cookie } = await s.pair()
  time += UNUSED_MS - 1000
  assert.equal((await s.call("/api/questions", { cookie })).status, 200)
  time += UNUSED_MS - 1000
  assert.equal((await s.call("/api/questions", { cookie })).status, 200)
  time += UNUSED_MS + 1000
  assert.equal((await s.call("/api/questions", { cookie })).status, 401)
})

const ask = async (s: Awaited<ReturnType<typeof setup>>, inputs = {}) => {
  const { engine } = await s.up()
  const run = await start(engine, "offers", inputs)
  await engine.idle(run)
  return { engine, run }
}

test("an answer is confirmed with the passkey and says which phone gave it", async () => {
  const s = await setup()
  const { key, cookie, id } = await s.pair()
  const { engine, run } = await ask(s)
  const { questions } = (await s.call("/api/questions", { cookie })).json
  assert.equal(questions.length, 1)
  assert.equal(questions[0].prompt, "Send the offer of 20?")
  assert.deepEqual(questions[0].files, [{ name: "offer.txt", size: 8 }])
  assert.equal((await s.call(`/api/file?question=${questions[0].id}&n=0`, { cookie })).body, "An offer")
  const refused = await s.call("/api/answer/begin", { cookie, body: { question: questions[0].id, choice: "drop" } })
  assert.equal(refused.status, 422)
  assert.match(refused.json.message, /needs the field "why"/)
  const effect = async (fields: Record<string, unknown>) => (await s.call("/api/answer/begin", { cookie, body: { question: questions[0].id, choice: "send", fields } })).json.effect
  assert.match(await effect({ amount: 1001 }), /can lead to "send", which writes \(POST\)/)
  assert.equal(await effect({}), undefined)
  const begun = await s.call("/api/answer/begin", { cookie, body: { question: questions[0].id, choice: "drop", note: "no", fields: { why: "too much" } } })
  assert.equal(begun.status, 200, begun.body)
  const done = await s.call("/api/answer/finish", { cookie, body: { ask: begun.json.ask, credential: key.get(begun.json.challenge) } })
  assert.equal(done.status, 200, done.body)
  await engine.idle(run)
  assert.equal(readRun(s.root, run)!.status, "succeeded")
  const event = readEvents(s.root, run).find((e) => e.type === "node_decided")!
  assert.deepEqual([event.data.choice, event.data.note, event.data.by, event.data.phone], ["drop", "no", "you", { id, name: "Test phone" }])
  const again = await s.call("/api/answer/finish", { cookie, body: { ask: begun.json.ask, credential: key.get(begun.json.challenge) } })
  assert.equal(again.status, 403)
})

test("a wrong, copied or borrowed signature answers nothing, and each try is used up", async () => {
  const s = await setup()
  const mine = await s.pair()
  const other = await s.pair()
  const { run } = await ask(s)
  const question = (await s.call("/api/questions", { cookie: mine.cookie })).json.questions[0].id
  const begin = async (cookie = mine.cookie) => (await s.call("/api/answer/begin", { cookie, body: { question, choice: "send" } })).json
  const finish = (cookie: string, body: unknown) => s.call("/api/answer/finish", { cookie, body })
  const twists: Twist[] = [{ origin: "https://evil.example" }, { rp: "evil.example" }, { flags: 1 }, { flags: 4 }, { type: "webauthn.create" }, { key: new Authenticator().pair.privateKey }, { id: "AAAA" }]
  for (const twist of twists) {
    const begun = await begin()
    assert.equal((await finish(mine.cookie, { ask: begun.ask, credential: mine.key.get(begun.challenge, twist) })).status, 403, JSON.stringify(Object.keys(twist)))
    assert.equal((await finish(mine.cookie, { ask: begun.ask, credential: mine.key.get(begun.challenge) })).status, 403)
  }
  const first = await begin()
  const second = await begin()
  assert.equal((await finish(mine.cookie, { ask: second.ask, credential: mine.key.get(first.challenge) })).status, 403, "a signature for another answer")
  assert.equal((await finish(other.cookie, { ask: first.ask, credential: mine.key.get(first.challenge) })).status, 403, "another phone's cookie")
  assert.equal((await finish(mine.cookie, { ask: (await begin()).ask })).status, 400)
  assert.equal(readRun(s.root, run)!.nodes.ask!.status, "waiting")
  assert.equal(readdirSync(join(s.root, ".flows", "inbox")).filter((n) => n.endsWith(".json")).length, 0)
})

test("a question whose file changed since it was read is not answered", async () => {
  const s = await setup()
  const { key, cookie } = await s.pair()
  await ask(s)
  const read = async () => (await s.call("/api/questions", { cookie })).json.questions[0]
  const before = await read()
  const begun = (await s.call("/api/answer/begin", { cookie, body: { question: before.id, choice: "send" } })).json
  writeFileSync(join(s.root, "offer.txt"), "Another offer")
  const done = await s.call("/api/answer/finish", { cookie, body: { ask: begun.ask, credential: key.get(begun.challenge) } })
  assert.equal(done.status, 409)
  const now = await read()
  assert.notEqual(now.id, before.id)
  assert.equal(now.files[0].changed, true)
  writeFileSync(join(s.root, "offer.txt"), "A third offer")
  assert.equal((await s.call("/api/answer/begin", { cookie, body: { question: now.id, choice: "send" } })).status, 409, "read once changed, then changed again")
})

test("with no host nothing is kept for later, and an answer that waited is refused", async () => {
  const s = await setup()
  const { cookie } = await s.pair()
  const engine = await s.engine()
  const run = await start(engine, "offers")
  await engine.idle(run)
  const { json } = await s.call("/api/questions", { cookie })
  assert.equal(json.running, false)
  assert.equal((await s.call("/api/answer/begin", { cookie, body: { question: json.questions[0].id, choice: "send" } })).status, 409)
  const gesture = { type: "decide", run, node: "ask", choice: "send", since: json.questions[0].since, by: "you", phone: { id: "a", name: "b" } } as const
  assert.equal((await engine.apply(gesture)).ok, false, "with no time of sending")
  await engine.close()
  // A file left by a door whose host died: its name says when it was sent.
  const old = `${Date.now() - 31_000}-0a0a0a0a`
  mkdirSync(join(s.root, ".flows", "inbox"), { recursive: true })
  writeFileSync(join(s.root, ".flows", "inbox", `${old}.json`), JSON.stringify(gesture))
  await s.up()
  const result = await gestureResult(s.root, old, 5000)
  assert.match(JSON.stringify(result), /came too late/)
  assert.equal(readRun(s.root, run)!.nodes.ask!.status, "waiting")
})

test("what stays at the desk is named, not told", async () => {
  const s = await setup({
    offers: `version: 1
nodes:
  ask: { type: human, prompt: "The secret plan?", phone: false }
  rows: { type: human, prompt: "Which rows?", fields: { rows: { type: table, columns: [a], required: true } } }
edges: []
` })
  const { cookie } = await s.pair()
  await ask(s)
  const { body, json } = await s.call("/api/questions", { cookie })
  assert.equal(json.questions.length, 2)
  assert.ok(json.questions.every((q: any) => q.desk && !q.prompt && !q.options))
  assert.doesNotMatch(body, /secret plan|Which rows/)
  for (const q of json.questions) {
    assert.equal((await s.call("/api/answer/begin", { cookie, body: { question: q.id, choice: "approve" } })).status, 403)
    assert.equal((await s.call(`/api/file?question=${q.id}&n=0`, { cookie })).status, 403)
  }
})

test("off shuts the door, and a phone can take itself out", async () => {
  const s = await setup()
  const { cookie } = await s.pair()
  assert.equal((await s.call("/api/forget", { cookie, body: {} })).status, 200)
  assert.equal((await s.call("/api/me", { cookie })).status, 401)
  const second = await s.pair()
  changePhones(s.root, (state) => { state.on = false })
  assert.equal((await s.call("/api/me", { cookie: second.cookie })).status, 403)
  await s.door.tick()
  await assert.rejects(s.call("/"), /ECONNREFUSED/)
})
