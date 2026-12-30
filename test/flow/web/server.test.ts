import assert from "node:assert/strict"
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { readNeeds, Engine } from "../../../src/flow/run/index.ts"
import { nodeDir } from "../../../src/flow/run/journal.ts"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { readLog, wholeLength } from "../../../src/flow/web/reads.ts"
import { agent, finished, send, start } from "../run/helpers.ts"
import { call, FLOW, project, serve } from "./helpers.ts"

test("only loopback hosts are served", async () => {
  const p = project({})
  for (const host of ["0.0.0.0", "192.168.1.4", "example.com", "::"]) {
    await assert.rejects(startFlowWeb({ root: p.root, host }), /this machine only/)
  }
})

test("a tunnel with another port is told which one to use, and nothing else is", async () => {
  const web = await serve(project({ review: FLOW }).root)
  const other = await call(web, "/runs", { headers: { host: "localhost:9" } })
  assert.equal(other.status, 403)
  assert.match(other.body, new RegExp(`port ${web.port} on its computer, and this address says 9[\\s\\S]*ssh -L ${web.port}:127\\.0\\.0\\.1:${web.port}`))
  assert.ok(!other.body.includes(web.token))
  for (const [path, host] of [["/api/flow/info", "localhost:9"], ["/", "evil.example:9"], ["/", `evil.example:${web.port}`]] as const) {
    assert.match((await call(web, path, { headers: { host } })).body, /bad_host/)
  }
})

test("the token, the Host header and the query are checked", async () => {
  const p = project({ review: FLOW })
  const web = await serve(p.root)
  assert.match(web.url, /^http:\/\/127\.0\.0\.1:\d+\/#t=[A-Za-z0-9_-]{22}$/)
  assert.equal((await call(web, "/api/flow/info")).status, 200)
  for (const authorization of [undefined, "Bearer nope", `Bearer ${web.token}x`, web.token]) {
    assert.equal((await call(web, "/api/flow/info", { headers: { authorization } })).status, 401)
  }
  assert.equal((await call(web, `/api/flow/info?t=${web.token}`)).status, 401)
  assert.equal((await call(web, "/?token=abc")).status, 401)
  for (const host of ["evil.example", `evil.example:${web.port}`, "127.0.0.1"]) {
    assert.equal((await call(web, "/api/flow/info", { headers: { host } })).status, 403)
    assert.equal((await call(web, "/", { headers: { host } })).status, 403)
  }
  const info = await call(web, "/api/flow/info")
  assert.equal(info.json.version, "9.9.9")
  assert.equal(info.json.write, true)
  assert.equal(info.json.project, "repo")
  assert.deepEqual(info.json.host, { running: false })
  assert.match(String(info.headers["content-security-policy"]), /frame-ancestors 'none'/)
  assert.equal(info.headers["x-content-type-options"], "nosniff")
  assert.equal(info.headers["referrer-policy"], "no-referrer")
  assert.equal(info.headers["cache-control"], "no-store")
  assert.equal((await call(web, "/api/flow/nothing")).status, 404)
  assert.equal((await call(web, "/api/other")).status, 404)
  assert.equal((await call(web, "/api/flow/info", { method: "DELETE" })).status, 405)
})

test("the page is served from the flow bundle", async () => {
  const p = project({})
  const web = await serve(p.root)
  const page = await call(web, "/", { headers: { authorization: undefined } })
  assert.ok(page.status === 200 || page.status === 503, String(page.status))
  if (page.status === 200) assert.match(String(page.headers["content-security-policy"]), /script-src 'self'/)
})

test("flows, runs, events, needs, providers and logs are read from the files", async () => {
  const p = project({ review: FLOW, broken: "version: 1\nnodes: {}\n" })
  const engine: Engine = await p.engine()
  p.fake.script = () => "drafted"
  const id = await start(engine, "review", { topic: "owls" })
  await engine.idle(id)
  const web = await serve(p.root)
  const flows = (await call(web, "/api/flow/flows")).json.flows
  const review = flows.find((f: any) => f.name === "review")
  assert.equal(review.valid, true)
  assert.equal(review.nodes, 2)
  assert.deepEqual(review.runs, { total: 1, active: 0, waiting: 1 })
  assert.equal(review.last.id, id)
  assert.equal(flows.find((f: any) => f.name === "broken").valid, false)

  const flow = (await call(web, "/api/flow/flows/review")).json
  assert.equal(flow.source, FLOW)
  assert.match(flow.flow.hash, /^[0-9a-f]{64}$/)
  assert.equal(flow.runs.length, 1)
  assert.equal((await call(web, "/api/flow/flows/nope")).status, 404)
  assert.equal((await call(web, "/api/flow/flows/..%2Fconfig")).status, 404)

  const runs = (await call(web, "/api/flow/runs?flow=review&status=waiting&limit=5")).json.runs
  assert.deepEqual(runs.map((r: any) => [r.id, r.active, r.nodes]), [[id, ["ask"], { succeeded: 1, waiting: 1 }]])
  assert.equal((await call(web, "/api/flow/runs?status=failed")).json.runs.length, 0)

  assert.equal((await call(web, `/api/flow/runs/${id}`)).json.run.nodes.ask.status, "waiting")
  assert.equal((await call(web, "/api/flow/runs/r-none")).status, 404)
  assert.equal((await call(web, "/api/flow/runs/..%2F..")).status, 404)
  const events = (await call(web, `/api/flow/runs/${id}/events`)).json.events
  assert.equal(events[0].type, "run_created")
  assert.equal((await call(web, `/api/flow/runs/${id}/events?after=${events.length - 1}`)).json.events.length, 1)

  const needs = (await call(web, "/api/flow/needs")).json.needs
  assert.deepEqual(needs, JSON.parse(JSON.stringify(engine.needs())))
  assert.equal(needs[0].request.prompt, "Ship owls?")

  const providers = (await call(web, "/api/flow/providers")).json
  assert.deepEqual(providers.providers.map((x: any) => [x.name, x.type, x.default, x.problems]), [["fake", "mock", true, []]])

  const logUrl = `/api/flow/runs/${id}/log?node=ask&visit=1`
  assert.deepEqual((await call(web, logUrl)).json, { text: "", next: 0, size: 0 })
  assert.equal((await call(web, `/api/flow/runs/${id}/log?node=../x`)).status, 404)
  assert.equal((await call(web, `/api/flow/runs/${id}/log?node=ask&visit=-1`)).status, 400)

  await send(engine, { type: "decide", run: id, node: "ask", choice: "approve" })
  await finished(engine, id)
  assert.deepEqual(readNeeds(p.root), [])
})

test("needs from the journals match the engine for items", async () => {
  const flow = `version: 1\nnodes:\n  each: { type: human, for_each: "[1, 2, 3]", prompt: "item {{ item }}" }\n  other: ${agent()}\n`
  const p = project({ many: flow })
  const engine = await p.engine()
  const id = await start(engine, "many")
  await engine.idle(id)
  assert.equal(engine.needs().length, 3)
  assert.deepEqual(readNeeds(p.root), engine.needs())
  await send(engine, { type: "decide", run: id, node: "each", index: 1, choice: "approve" })
  assert.deepEqual(readNeeds(p.root).map((n) => n.index), [0, 2])
})

test("the log is read by byte offset without cutting a character", async () => {
  const p = project({})
  const dir = nodeDir(p.root, "r-1", "a", 1)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, "log.txt")
  const text = "ab€😀"
  const bytes = Buffer.from(text)
  writeFileSync(path, bytes.subarray(0, 4))
  assert.ok(Date.now() - Date.parse(readLog(path, 0).at!) < 60_000, "when it was last written to")
  const read = (offset: number) => { const { at: _at, ...rest } = readLog(path, offset); return rest }
  assert.deepEqual(read(0), { text: "ab", next: 2, size: 4 })
  appendFileSync(path, bytes.subarray(4))
  assert.deepEqual(read(2), { text: "€😀", next: bytes.length, size: bytes.length })
  assert.deepEqual(read(999), { text: "", next: bytes.length, size: bytes.length })
  for (let end = 0; end <= bytes.length; end++) {
    const part = bytes.subarray(0, end)
    assert.ok(text.startsWith(part.subarray(0, wholeLength(part)).toString()))
  }
  writeFileSync(path, "é".repeat(200_000))
  const first = readLog(path, 0)
  assert.equal(first.next, 256 * 1024)
  assert.equal(first.text + readLog(path, first.next).text, "é".repeat(200_000))
})
