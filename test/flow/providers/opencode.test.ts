import assert from "node:assert/strict"
import { createServer, type ServerResponse } from "node:http"
import { test, type TestContext } from "node:test"
import { createProviders } from "../../../src/flow/providers/index.ts"
import type { AgentEvent } from "../../../src/flow/types.ts"
import { flows, never, request, tempRoot } from "./helpers.ts"

/** A stand-in for the opencode V2 routes the provider uses. Shapes copied from opencode 2.5.1. */
async function fake(t: TestContext, end: { idle: object; text?: string; hang?: boolean; cut?: "open" | "ended"; status?: number }) {
  const seen: { method: string; path: string; body: any; auth?: string }[] = []
  let stream: ServerResponse | undefined
  const server = createServer(async (req, res) => {
    let raw = ""
    for await (const c of req) raw += c
    const path = req.url!
    seen.push({ method: req.method!, path, body: raw ? JSON.parse(raw) : undefined, auth: req.headers.authorization })
    const send = (data: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)) }
    const emit = (type: string, data: object) => stream!.write(`data: ${JSON.stringify({ type, data: { sessionID: "ses_1", ...data } })}\n\n`)
    if (path === "/api/event") { stream = res; res.writeHead(200, { "content-type": "text/event-stream" }); res.write(": hi\n\n") }
    else if (path === "/api/session") send(end.status ? { message: "nope" } : { data: { id: "ses_1" } }, end.status ?? 200)
    else if (path.endsWith("/prompt")) {
      emit("session.retry.scheduled", { attempt: 2, at: 1_767_225_600_000, error: { type: "provider.rate-limit", message: "Too many requests", status: 429 } })
      emit("session.text.started", {})
      emit("session.tool.input.started", { id: "c1", name: "shell" })
      emit("session.tool.called", { id: "c1", input: { command: "ls" } })
      emit("session.text.ended", { text: "working" })
      emit("session.usage.updated", { cost: 0.0394, tokens: { input: 200, output: 9, reasoning: 1, cache: { read: 27, write: 3 } } })
      // The order of opencode 2.6.7: a request that goes out is not told, its step starts with the answer.
      if (end.cut) for (const type of ["session.execution.started", "session.step.started", "session.step.streamed"]) emit(type, {})
      if (end.cut) emit("session.step.ended", { finish: end.cut === "open" ? "tool-calls" : "stop" })
      emit("permission.asked", { id: "per_1", action: "shell" })
      if (!end.cut) emit("session.execution.succeeded", {})
      send({ data: { id: "msg_1" } })
    } else if (path.endsWith("/wait")) { if (!end.hang) setTimeout(() => { res.writeHead(204); res.end() }, 30) }
    else if (path.endsWith("/context")) {
      const assistant = (text: string) => ({ type: "assistant", model: { providerID: "p", id: "m" }, cost: 0.5, tokens: { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 0 } }, content: [{ type: "text", text }] })
      send({ data: [{ id: "msg_0", type: "idle" }, { id: "msg_1", type: "user" }, assistant("first"), assistant(end.text ?? "final"), { type: "idle", ...end.idle }] })
    } else send({ interrupted: true })
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const root = tempRoot(t)
  const provider = createProviders(flows({ o: { type: "opencode", url, password_env: "PW", agent: "build" } }), { root, env: { PW: "secret" } }).get("o")!
  t.after(() => provider.close!())
  return { root, provider, seen }
}

test("attaches, creates a session, follows events and reads the result", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  const events: AgentEvent[] = []
  const out = await provider.run(request(root, { model: "p/sub/m", isolated: true }), (e) => events.push(e), never)
  assert.deepEqual(out, { text: "final", session: "ses_1", model: "p/m", usage: { input_tokens: 10, output_tokens: 10, cost_usd: 1 } })
  const create = seen.find((s) => s.path === "/api/session")!
  assert.equal(create.auth, `Basic ${Buffer.from("opencode:secret").toString("base64")}`)
  assert.equal(create.body.agent, "build")
  assert.deepEqual(create.body.model, { providerID: "p", id: "sub/m" })
  assert.deepEqual(create.body.location, { directory: root })
  assert.deepEqual(create.body.metadata, { openflow: { run: "r-20260101-000000-abcd", node: "build" } })
  assert.deepEqual(create.body.permissions.slice(-2).map((r: { effect: string; resource: string }) => `${r.effect} ${r.resource}`), ["deny *.flows/secrets.env", "deny *.flows/state/phone/*"])
  assert.deepEqual(events.filter((e) => e.kind !== "status" && e.kind !== "activity").map((e) => `${e.kind}:${e.text}`), ["text:working", "tool:shell ls"], "the tool was called after the words that opencode sends last")
  assert.deepEqual(events.filter((e) => e.kind === "status").map((e) => e.text), ["session", "call refused, try 2 at 2026-01-01T00:00:00.000Z: Too many requests", "usage 230 10 0.0394", "permission refused: shell"])
  assert.deepEqual(seen.find((s) => s.path.endsWith("/per_1/reply"))?.body.decision, "reject")
})

test("provider failures and agent failures are told apart", async (t) => {
  const cases: [object, string, string][] = [
    [{ type: "provider.no-route", message: "Model unavailable: p/m" }, "model_unavailable", "provider"],
    [{ type: "provider.auth", message: "p request failed (401)" }, "auth", "provider"],
    [{ type: "provider.api", message: "p request failed (429)" }, "quota", "provider"],
    [{ type: "provider.api", message: "p request failed (503)" }, "provider_error", "provider"],
    [{ type: "tool.failed", message: "the tool broke" }, "agent_error", "agent"],
  ]
  for (const [error, code, kind] of cases) {
    const { root, provider } = await fake(t, { idle: { outcome: "failed", error } })
    await assert.rejects(provider.run(request(root), () => {}, never), { code, kind })
  }
  const http = await fake(t, { idle: {}, status: 500 })
  await assert.rejects(http.provider.run(request(http.root), () => {}, never), { kind: "provider" })
  const bad = await fake(t, { idle: {}, status: 400 })
  await assert.rejects(bad.provider.run(request(bad.root), () => {}, never), { kind: "agent" })
})

test("abort interrupts the session", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: {}, hang: true })
  const stop = new AbortController()
  const running = provider.run(request(root), () => {}, stop.signal)
  while (!seen.some((s) => s.path.endsWith("/wait"))) await new Promise((r) => setTimeout(r, 10))
  stop.abort()
  await assert.rejects(running, { code: "cancelled" })
  assert.ok(seen.some((s) => s.path.endsWith("/interrupt")))
})

test("a request stopped on its way is told as a guess of its tokens, one that ended is not", async (t) => {
  for (const cut of ["open", "ended"] as const) {
    const { root, provider } = await fake(t, { idle: {}, hang: true, cut })
    const events: AgentEvent[] = []
    const stop = new AbortController()
    const running = provider.run(request(root), (e) => events.push(e), stop.signal)
    setTimeout(() => stop.abort(), 1200)
    await assert.rejects(running, { code: "cancelled" })
    const last = events.findLast((e) => e.usage)!
    assert.equal(last.usage!.cost_usd, 0.0394)
    if (cut === "ended") assert.equal(last.cut, undefined)
    // The input of the step before, in the cache by now, and 60 tokens for each second.
    else assert.ok(last.cut!.input === 230 && last.cut!.cached === 230 && last.cut!.output >= 40 && last.cut!.output < 200, JSON.stringify(last.cut))
  }
})

test("a read-only request denies edits in the new session", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  await provider.run(request(root, { readonly: true, isolated: true }), () => {}, never)
  const rules = seen.find((s) => s.path === "/api/session")!.body.permissions
  assert.deepEqual(rules.slice(-3), [{ action: "edit", resource: "*", effect: "deny" }, { action: "read", resource: "*.flows/secrets.env", effect: "deny" }, { action: "read", resource: "*.flows/state/phone/*", effect: "deny" }])
})

test("a request without tools denies every action, after every other rule", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  await provider.run(request(root, { toolless: true, isolated: true }), () => {}, never)
  assert.deepEqual(seen.find((s) => s.path === "/api/session")!.body.permissions.at(-1), { action: "*", resource: "*", effect: "deny" })
})

test("a request with a list of files denies everything, allows those, shuts links, and repeats it in a session that goes on", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  const reads = { files: ["a.txt"], folders: ["data"], shut: ["data/l"] }
  await provider.run(request(root, { reads, readonly: true }), () => {}, never)
  const rules = seen.find((s) => s.path === "/api/session")!.body.permissions
  const said = rules.map((r: { action: string; resource: string; effect: string }) => `${r.effect} ${r.action} ${r.resource}`)
  assert.deepEqual(said, ["deny edit *", "deny * *", "allow read a.txt", "allow read data", "allow read data/*", "deny read data/l", "deny read data/l/*", "deny read *.flows/secrets.env", "deny read *.flows/state/phone/*"])
  await provider.run(request(root, { reads, readonly: true, session: "ses_1" }), () => {}, never)
  assert.deepEqual(seen.find((s) => s.method === "PATCH")!.body.permissions, rules)
})

test("effort is sent as the variant of the model", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  await provider.run(request(root, { model: "p/m", effort: "low" }), () => {}, never)
  assert.deepEqual(seen.find((s) => s.path === "/api/session")!.body.model, { providerID: "p", id: "m", variant: "low" })
})

test("a session once shut to tools gets them back when it is continued and the request says so", async (t) => {
  const { root, provider, seen } = await fake(t, { idle: { outcome: "succeeded" } })
  await provider.run(request(root, { toolless: false, session: "ses_1" }), () => {}, never)
  const rules = seen.find((s) => s.method === "PATCH")!.body.permissions
  assert.ok(!rules.some((r: { action: string; resource: string }) => r.action === "*" && r.resource === "*"), JSON.stringify(rules))
})
