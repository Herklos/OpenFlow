import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createServer, type IncomingHttpHeaders } from "node:http"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { CONFIG, project, run, settle, until } from "./helpers.ts"

const ASK = `version: 1
title: Ask a person
inputs:
  secret: { type: string, default: TOPSECRET-input }
nodes:
  ask: { type: human, title: Choose, prompt: "TOPSECRET-prompt {{ inputs.secret }}", options: [go, stop] }
  end: { type: set, values: { x: "{{ inputs.secret }}" } }
edges:
  - ask -> end
`
const BROKEN = "version: 1\nnodes:\n  a: { type: script, run: 'echo TOPSECRET-error >&2; exit 3', sandbox: false }\n"

type Hit = { path: string; headers: IncomingHttpHeaders; body: string }

async function server(t: TestContext, status: (hits: Hit[], path: string) => number = () => 204) {
  const hits: Hit[] = []
  const http = createServer((req, res) => {
    let body = ""
    req.on("data", (chunk) => { body += chunk })
    req.on("end", () => {
      hits.push({ path: req.url!, headers: req.headers, body })
      res.writeHead(status(hits, req.url!), { location: "/elsewhere" }).end()
    })
  })
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done))
  t.after(() => { http.close(); http.closeAllConnections() })
  return { hits, url: `http://127.0.0.1:${(http.address() as { port: number }).port}` }
}

const config = (...targets: string[]) => `${CONFIG}notify:\n${targets.map((x) => `  - ${x}\n`).join("")}`
const bodies = (hits: Hit[]) => hits.map((h) => JSON.parse(h.body) as Record<string, any>)
const sent = (root: string) => Object.values(JSON.parse(readFileSync(join(root, ".flows/state/notify.json"), "utf8")).sent) as { sent?: string; gave_up?: string; tries?: number }[]

test("signed POSTs and commands get ids and a hint, never what is inside the run", async (t) => {
  const web = await server(t)
  process.env.OPENFLOW_TEST_SECRET = "s3cret"
  t.after(() => { delete process.env.OPENFLOW_TEST_SECRET })
  const script = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>require('fs').appendFileSync('heard.ndjson',s+'\\n'))"
  const p = project(t, { ask: ASK, broken: BROKEN }, config(
    `{ on: [needs, failed, succeeded, paused], url: "${web.url}/hook", secret_env: OPENFLOW_TEST_SECRET }`,
    `{ on: [needs], flows: [ask], command: ${JSON.stringify([process.execPath, "-e", script])} }`,
  ))
  const host = await p.host()
  const asked = await run(host, "ask")
  await until(() => web.hits.length === 1 && existsSync(join(p.root, "heard.ndjson")))
  await host.engine.apply({ type: "pause", run: asked.id })
  await until(() => web.hits.length === 2)
  await host.engine.apply({ type: "resume", run: asked.id })
  await host.engine.apply({ type: "decide", run: asked.id, node: "ask", choice: "go" })
  await run(host, "broken")
  await until(() => web.hits.length === 4)
  await settle()

  const got = bodies(web.hits)
  assert.deepEqual(got.map((b) => b.event).sort(), ["failed", "needs", "paused", "succeeded"])
  const needs = got.find((b) => b.event === "needs")!
  assert.equal(needs.hint, `openflow decide ${asked.id} ask go|stop`)
  assert.deepEqual([needs.run, needs.flow, needs.flow_title, needs.node, needs.node_title, needs.status], [asked.id, "ask", "Ask a person", "ask", "Choose", "waiting"])
  assert.deepEqual(needs.options, [{ id: "go", label: "go" }, { id: "stop", label: "stop" }])
  assert.equal(got.find((b) => b.event === "paused")!.reason, "owner")
  assert.equal(new Set(got.map((b) => b.id)).size, 4)
  for (const hit of web.hits) {
    assert.equal(hit.headers["x-openflow-signature"], `sha256=${createHmac("sha256", "s3cret").update(hit.body).digest("hex")}`)
    assert.doesNotMatch(hit.body, /TOPSECRET/)
  }
  const heard = readFileSync(join(p.root, "heard.ndjson"), "utf8").trim().split("\n")
  assert.equal(heard.length, 1)
  assert.equal(JSON.parse(heard[0]!).id, needs.id)

  await host.close()
  await p.host()
  await settle()
  assert.equal(web.hits.length, 4, "sent once")
})

test("three tries, redirects not followed, and what was not delivered is sent by the next host", async (t) => {
  let up = false
  const web = await server(t, (hits, path) => (path === "/moved" ? 302 : up ? 200 : hits.filter((h) => h.path === "/late").length < 2 ? 500 : 200))
  const p = project(t, { ask: ASK }, config(`{ on: [needs], url: "${web.url}/moved" }`, `{ on: [needs], url: "${web.url}/late" }`))
  let host = await p.host({ notifyRetryMs: 10 })
  await run(host, "ask")
  await until(() => web.hits.length >= 5, 20_000)
  await settle()
  assert.deepEqual(web.hits.map((h) => h.path).sort(), ["/late", "/late", "/moved", "/moved", "/moved"])
  assert.equal(new Set(bodies(web.hits).map((b) => b.id)).size, 1, "the same delivery id on every try")
  assert.deepEqual(sent(p.root).map((e) => !!e.sent).sort(), [false, true])
  assert.ok(sent(p.root).some((e) => e.gave_up && e.tries === 3))
  assert.ok(p.logs.every((line) => !line.includes(web.url)), "addresses can hold tokens")
  await host.close()

  // One try made, then the host goes: the next one tries again.
  up = false
  const q = project(t, { ask: ASK }, config(`{ on: [needs], url: "${web.url}/later" }`))
  const failing = await server(t, () => (up ? 200 : 500))
  q.write(".flows/config.yaml", config(`{ on: [needs], url: "${failing.url}/x" }`))
  host = await q.host({ notifyRetryMs: 60_000 })
  await run(host, "ask")
  await host.close()
  assert.equal(failing.hits.length, 1)
  up = true
  await q.host()
  await until(() => failing.hits.length === 2)
  assert.equal(bodies(failing.hits)[0]!.id, bodies(failing.hits)[1]!.id)
})

test("older events are not sent, nothing is sent unsigned, and a missing secret is a warning", async (t) => {
  const web = await server(t)
  delete process.env.OPENFLOW_TEST_MISSING
  const p = project(t, { ask: ASK })
  let host = await p.host()
  await run(host, "ask")
  await host.close()
  p.write(".flows/config.yaml", config(`{ on: [needs], url: "${web.url}/open" }`, `{ on: [needs], url: "${web.url}/signed", secret_env: OPENFLOW_TEST_MISSING }`))
  const loaded = loadConfig(p.root)
  assert.deepEqual(loaded.problems.map((x) => [x.severity, x.path]), [["warning", "notify.1.secret_env"]])
  host = await p.host()
  await settle()
  assert.equal(web.hits.length, 0)
  await run(host, "ask")
  await until(() => web.hits.length === 1)
  await settle()
  assert.deepEqual(web.hits.map((h) => h.path), ["/open"])
})

test("notify is checked when the config loads", (t) => {
  for (const [target, message] of [
    ["{ on: [needs] }", /exactly one of/], ["{ on: [done], command: [x] }", /list of needs/], ["{ on: [needs], command: [] }", /non-empty/],
    ["{ on: [needs], url: 'file:///x' }", /http or https/], ["{ on: [needs], command: [x], secret_env: A }", /goes with `url`/], ["{ on: [needs], command: [x], to: me }", /unknown key/],
  ] as const) {
    const p = project(t, {}, config(target))
    assert.match(loadConfig(p.root).problems.map((x) => x.message).join("; "), message, target)
  }
})
