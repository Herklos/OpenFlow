import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError, createClient, query, type Fetcher } from "../../../apps/openflow/src/api/client.ts"
import { runLive } from "../../../apps/openflow/src/api/live-loop.ts"
import { takeHashToken } from "../../../apps/openflow/src/api/token.ts"
import { decodeStreamEvent, initialLive, liveReducer, runKey, type LiveAction } from "../../../apps/openflow/src/model/stream.ts"

test("the token leaves the fragment", () => {
  assert.deepEqual(takeHashToken("#t=abc"), { token: "abc", hash: "" })
  assert.deepEqual(takeHashToken("#t=abc&x=1"), { token: "abc", hash: "#x=1" })
  assert.deepEqual(takeHashToken("#section"), { token: "", hash: "#section" })
})

test("requests carry the bearer token and a gesture has a click id", async () => {
  const seen: { url: string; init: RequestInit }[] = []
  const fetcher = (async (url: string, init: RequestInit) => { seen.push({ url, init }); return Response.json({ ok: true, queued: false }) }) as Fetcher
  const client = createClient(() => "secret", fetcher)
  await client.gesture({ type: "pause", run: "r-1" })
  assert.equal(seen[0]!.url, "/api/flow/gesture")
  assert.equal((seen[0]!.init.headers as Record<string, string>).authorization, "Bearer secret")
  assert.ok(JSON.parse(String(seen[0]!.init.body)).click_id)
})

test("failures become errors with the server's code", async () => {
  const client = createClient(() => "", (async () => Response.json({ error: "flow_changed", message: "Changed." }, { status: 409 })) as Fetcher)
  await assert.rejects(client.put("/flows/x", {}), (error: ApiError) => error.code === "flow_changed" && error.status === 409)
  const down = createClient(() => "", (async () => { throw new TypeError("offline") }) as Fetcher)
  await assert.rejects(down.get("/info"), (error: ApiError) => error.code === "network")
})

test("query strings skip empty values", () => {
  assert.equal(query({ flow: "a b", status: "", limit: 5 }), "?flow=a+b&limit=5")
  assert.equal(query({}), "")
})

test("stream frames decode and bad ones are dropped", () => {
  assert.deepEqual(decodeStreamEvent("run", '{"id":"r-1","seq":4,"status":"running"}'), { type: "run", id: "r-1", seq: 4, status: "running" })
  assert.deepEqual(decodeStreamEvent("host", '{"running":false}'), { type: "host", running: false })
  assert.equal(decodeStreamEvent("run", "{"), null)
  assert.equal(decodeStreamEvent("other", "{}"), null)
})

test("the reducer moves only the counters an event touches", () => {
  let state = liveReducer(initialLive, { type: "event", event: { type: "run", id: "a", seq: 1, status: "running" } })
  assert.equal(runKey(state, "a"), "0.1")
  assert.equal(runKey(state, "b"), "0.0")
  state = liveReducer(state, { type: "poll" })
  assert.equal(runKey(state, "b"), "1.0")
  state = liveReducer(state, { type: "event", event: { type: "host", running: false } })
  assert.equal(state.host, false)
})

test("a broken stream polls, then reconnects", async () => {
  const stop = new AbortController()
  const actions: LiveAction[] = []
  let calls = 0
  const fetcher = (async () => {
    calls++
    if (calls === 1) throw new TypeError("down")
    return new Response("event: hello\ndata: {}\n\n")
  }) as Fetcher
  await runLive({ token: () => "t", signal: stop.signal, fetcher, pollMs: 1, dispatch: (a) => { actions.push(a); if (a.type === "event") stop.abort() } })
  assert.deepEqual(actions.map((a) => (a.type === "connection" ? a.connection : a.type)), ["polling", "poll", "open", "event"])
})

test("a refused token stops the loop", async () => {
  const actions: LiveAction[] = []
  await runLive({ token: () => "", signal: new AbortController().signal, fetcher: (async () => new Response("", { status: 401 })) as Fetcher, dispatch: (a) => actions.push(a) })
  assert.deepEqual(actions, [{ type: "connection", connection: "denied" }])
})
