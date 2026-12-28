import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { join } from "node:path"
import { after, test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { call, FLOW, project, serve } from "./helpers.ts"

const sha = (text: string) => createHash("sha256").update(text).digest("hex")
const inbox = (root: string) => {
  try { return readdirSync(join(root, ".flows", "inbox")).filter((n) => n.endsWith(".json")) } catch { return [] }
}
const hosted = `version: 1\ninputs:\n  topic: { type: string, required: true }\nnodes:\n  ask: { type: human, prompt: "Ship {{ inputs.topic }}?" }\n`

test("a flow is saved only over the version it was read from, and only when valid", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root)
  const put = (name: string, body: unknown) => call(web, `/api/flow/flows/${name}`, { method: "PUT", body })
  const next = FLOW.replace("title: Review", "title: Reviewed")

  const stale = await put("review", { source: next, base_hash: sha("old") })
  assert.equal(stale.status, 409)
  assert.equal(stale.json.error, "flow_changed")
  assert.equal((await put("review", { source: next })).status, 409)
  assert.equal((await put("gone", { source: next, base_hash: sha(FLOW) })).status, 409)

  const broken = await put("review", { source: "version: 1\nnodes: {}\n", base_hash: sha(FLOW) })
  assert.equal(broken.status, 422)
  assert.ok(broken.json.problems.length)
  assert.equal(readFileSync(join(p.root, ".flows/flows/review.yaml"), "utf8"), FLOW)

  const saved = await put("review", { source: next, base_hash: sha(FLOW) })
  assert.equal(saved.status, 200)
  assert.equal(saved.json.flow.hash, sha(next))
  assert.equal(readFileSync(join(p.root, ".flows/flows/review.yaml"), "utf8"), next)
  assert.equal((await put("fresh", { source: FLOW })).status, 200)
  assert.deepEqual(readdirSync(join(p.root, ".flows/flows")).sort(), ["fresh.yaml", "review.yaml"])

  for (const name of ["..%2Fconfig", "A", "a.b", "%2Fetc"]) assert.equal((await put(name, { source: FLOW })).status, 400, name)
  writeFileSync(join(p.base, "outside.yaml"), FLOW)
  symlinkSync(join(p.base, "outside.yaml"), join(p.root, ".flows/flows/link.yaml"))
  assert.equal((await put("link", { source: next, base_hash: sha(FLOW) })).json.error, "invalid_path")
  assert.equal(readFileSync(join(p.base, "outside.yaml"), "utf8"), FLOW)
})

test("writes need the page's origin, JSON and a bounded body", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root)
  const post = (options: object) => call(web, "/api/flow/validate", { method: "POST", body: { name: "a", source: FLOW }, ...options })
  assert.equal((await post({})).status, 200)
  for (const origin of [undefined, "http://evil.example", "null", `https://127.0.0.1:${web.port}`]) assert.equal((await post({ headers: { origin } })).status, 403)
  assert.equal((await post({ headers: { "sec-fetch-site": "cross-site" } })).status, 403)
  assert.equal((await post({ headers: { "content-type": "text/plain" } })).status, 415)
  assert.equal((await post({ raw: "{" })).status, 400)
  assert.equal((await post({ raw: "[]" })).status, 400)
  assert.equal((await post({ raw: JSON.stringify({ name: "a", source: "x".repeat(3 * 1024 * 1024) }) })).status, 413)
  const chunked = { raw: "x".repeat(3 * 1024 * 1024), headers: { "transfer-encoding": "chunked" } }
  assert.equal((await post(chunked)).status, 413)
  assert.equal((await post({})).status, 200)
})

test("a caller that is still sending gets the refusal, not a reset connection", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root)
  const size = 3 * 1024 * 1024
  const headers = ["POST /api/flow/validate HTTP/1.1", `Host: 127.0.0.1:${web.port}`, `Origin: http://127.0.0.1:${web.port}`, `Authorization: Bearer ${web.token}`, "Content-Type: application/json"]
  const half = "x".repeat(size / 2)
  const chunk = `${(size / 2).toString(16)}\r\n${half}\r\n`
  for (const [length, part, end] of [[`Content-Length: ${size}`, half, ""], ["Transfer-Encoding: chunked", chunk.repeat(2), "0\r\n\r\n"]] as const) {
    const socket = connect(web.port, "127.0.0.1")
    let text = ""
    socket.setEncoding("utf8").on("data", (data) => { text += data })
    const closed = once(socket, "close")
    socket.write(`${[...headers, length].join("\r\n")}\r\n\r\n${part}`)
    while (!text.includes("too_large")) await Promise.race([once(socket, "data"), closed.then(() => assert.fail("closed without a reply"))])
    assert.match(text, /^HTTP\/1\.1 413 [\s\S]*\r\nConnection: close\r\n/i)
    await new Promise((r) => setTimeout(r, 50))
    assert.equal(socket.readableEnded, false, "closed while the caller was still sending")
    socket.write(part + end)
    await closed
  }
})

test("read-only mode validates but changes nothing", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root, false)
  const checked = await call(web, "/api/flow/validate", { method: "POST", body: { name: "review", source: "version: 1\nnodes: {}\n" } })
  assert.equal(checked.status, 200)
  assert.ok(checked.json.flow.problems.length)
  for (const [method, path] of [["PUT", "/api/flow/flows/review"], ["POST", "/api/flow/gesture"]] as const) {
    const refused = await call(web, path, { method, body: { source: FLOW, gesture: { type: "pause", run: "r-1" } } })
    assert.equal(refused.status, 403)
    assert.equal(refused.json.error, "read_only")
  }
  assert.deepEqual(inbox(p.root), [])
})

test("with no host a gesture is queued once per click", async () => {
  const p = project({ hosted })
  const web = await serve(p.root)
  const send = (body: unknown) => call(web, "/api/flow/gesture", { method: "POST", body })
  const start = { gesture: { type: "start", flow: "hosted", inputs: { topic: "tea" } }, click_id: "click-0001" }
  const [a, b] = await Promise.all([send(start), send(start)])
  assert.equal(a.json.queued, true)
  assert.match(a.json.run, /^r-\d{8}-\d{6}-[0-9a-f]{4}$/)
  assert.deepEqual(b.json, a.json)
  assert.equal(inbox(p.root).length, 1)
  assert.equal((await send({ ...start, gesture: { type: "pause", run: "r-1" } })).status, 409)

  await send({ gesture: { type: "decide", run: a.json.run, node: "ask", choice: "approve", by: "mallory", extra: 1 } })
  const files = inbox(p.root).map((n) => JSON.parse(readFileSync(join(p.root, ".flows/inbox", n), "utf8")))
  assert.equal(files.find((g) => g.type === "decide").by, "you")
  assert.equal("extra" in files.find((g) => g.type === "decide"), false)

  for (const gesture of [undefined, { type: "nope" }, { type: "cancel" }, { type: "cancel", run: "../x" }, { type: "start", flow: "../x" }, { type: "decide", run: "r-1", node: "ask", choice: "a", index: -1 }]) {
    assert.equal((await send({ gesture })).status, 400, JSON.stringify(gesture))
  }
  assert.equal(inbox(p.root).length, 2)
})

test("with a host the engine's answer comes back", async () => {
  const p = project({ hosted })
  const host = await startHost({ root: p.root })
  after(() => host.close())
  const web = await serve(p.root)
  const send = (gesture: unknown) => call(web, "/api/flow/gesture", { method: "POST", body: { gesture } })

  const started = await send({ type: "start", flow: "hosted", inputs: { topic: "tea" } })
  assert.equal(started.status, 200, started.body)
  assert.equal(started.json.queued, false)
  const run = started.json.run
  await host.engine.idle(run)

  const missing = await send({ type: "start", flow: "absent", inputs: {} })
  assert.equal(missing.status, 404)
  assert.match(missing.json.message, /no flow named "absent"/)
  assert.equal((await send({ type: "start", flow: "hosted", inputs: {} })).status, 422)
  const choice = await send({ type: "decide", run, node: "ask", choice: "maybe" })
  assert.equal(choice.status, 422)
  assert.match(choice.json.message, /choose one of: approve, reject/)
  assert.equal((await send({ type: "cancel", run: "r-nope" })).status, 404)

  const old = await send({ type: "decide", run, node: "ask", choice: "approve", since: "2020-01-01T00:00:00.000Z" })
  assert.deepEqual([old.status, old.json.error], [409, "stale"], "an answer to another question than the one that waits")
  const { since } = (await call(web, "/api/flow/needs")).json.needs.find((n: { run: string }) => n.run === run).request
  assert.equal((await send({ type: "decide", run, node: "ask", choice: "approve", since })).status, 200)
  await host.engine.idle(run)
  const state = (await call(web, `/api/flow/runs/${run}`)).json.run
  assert.equal(state.status, "succeeded")
  assert.equal(state.nodes.ask.output.by, "you")
  assert.equal((await send({ type: "decide", run, node: "ask", choice: "approve" })).status, 409)
})
