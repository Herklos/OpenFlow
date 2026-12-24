import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { pickArtifact } from "../../../src/flow/run/artifacts/read.ts"
import { runsDir } from "../../../src/flow/run/journal.ts"
import { finished, project, send, start, until } from "../run/helpers.ts"
import { absent, everything, json, server } from "./helpers.ts"

const TOKEN = 'tok"en-sécret+123456'
process.env.HTTP_TEST_TOKEN = "tok-en-secret+123456"
const PLAIN = process.env.HTTP_TEST_TOKEN

const config = (url: string) => `secrets: { key: { env: HTTP_TEST_TOKEN }, filed: { env: HTTP_TEST_FILED } }
connections:
  api: { type: http, base_url: "${url}/v1", headers: { authorization: "Bearer \${{ secret.key }}" } }
`
const flow = (nodes: string, rest = "") => `version: 1\nnodes:\n${nodes}${rest}`

test("a request carries the secret, and nothing the run writes holds it", async () => {
  const api = await server((seen, res) => json(res, { echo: seen.headers.authorization, filed: seen.headers["x-filed"], body: seen.body ? JSON.parse(seen.body) : null }, 200, { "x-token": PLAIN }))
  const made = project({
    f: flow(`  get: { type: http, connection: api, url: "/a/{{ inputs.id }}", query: { status: open }, headers: { x-filed: "\${{ secret.filed }}" }, output: { type: object, properties: { echo: { type: string } } } }
  said: { type: set, values: { again: "{{ nodes.get.output.body.echo }}", filed: "{{ nodes.get.output.body.filed }}" } }
  file: { type: http, connection: api, url: /b, output_as: file }
  show: { type: script, sandbox: false, run: 'printf %s "\${HTTP_TEST_TOKEN%??????}"; sleep 0.05; printf %s "\${HTTP_TEST_TOKEN#??????????????}"; echo; echo $HTTP_TEST_TOKEN | base64; echo $HTTP_TEST_TOKEN >&2; exit 1' }
`, "edges: [ get -> said -> file -> show ]\ninputs: { id: { type: string, default: 'x y' } }\n"),
  }, config(api.url))
  made.write(".flows/secrets.env", `HTTP_TEST_FILED='${TOKEN}'\n`)
  const engine = await made.engine()
  const id = await start(engine, "f")
  const run = await finished(engine, id)
  assert.equal(api.requests[0]!.url, "/v1/a/x%20y?status=open")
  assert.equal(api.requests[0]!.headers.authorization, `Bearer ${PLAIN}`)
  assert.deepEqual(run.nodes.said!.output, { again: "Bearer ***", filed: "***" })
  const [kept] = run.nodes.file!.artifacts!
  assert.deepEqual([kept!.name, kept!.path, kept!.visit], ["b", "files/file/1/b", 1])
  assert.equal(pickArtifact(run, "file", "b")?.run, id)
  assert.ok(existsSync(join(runsDir(made.root), id, kept!.path)))
  assert.equal(run.nodes.show!.status, "failed")
  const written = everything(join(runsDir(made.root), id))
  absent(written, PLAIN)
  absent(written, TOKEN)
  absent(Buffer.from(written, "latin1").toString("utf8"), TOKEN)
  absent(JSON.stringify(run), PLAIN)
})

test("statuses: retryable ones wait as asked, redirects and large bodies fail", async () => {
  let busy = 0
  const other = await server((_, res) => json(res, {}))
  const api = await server((seen, res) => {
    if (seen.url === "/v1/busy") return void (busy++ ? json(res, { ok: 1 }) : res.writeHead(429, { "retry-after": "2" }).end("slow down"))
    if (seen.url === "/v1/away") return void res.writeHead(302, { location: `${other.url}/x` }).end()
    if (seen.url === "/v1/big") return void res.end(Buffer.alloc(6 * 1024 * 1024))
    res.writeHead(404).end("nothing")
  })
  const made = project({
    busy: flow(`  a: { type: http, connection: api, url: /busy, retry: { max: 1, delay_ms: 1 } }\n`),
    away: flow(`  a: { type: http, connection: api, url: /away }\n`),
    big: flow(`  a: { type: http, connection: api, url: /big }\n`),
    gone: flow(`  a: { type: http, connection: api, url: /gone, ok_status: [200, 404], output_as: text }\n`),
  }, config(api.url))
  const engine = await made.engine()
  const first = await start(engine, "busy")
  await until(() => engine.get(first)!.nodes.a!.status === "retrying")
  await made.clock.advance(1000)
  assert.equal(busy, 1)
  await made.clock.advance(1500)
  assert.equal((await finished(engine, first)).status, "succeeded")
  const away = await finished(engine, await start(engine, "away"))
  assert.equal(away.error!.code, "redirect_refused")
  assert.equal(other.requests.length, 0)
  assert.equal((await finished(engine, await start(engine, "big"))).error!.code, "too_large")
  const gone = await finished(engine, await start(engine, "gone"))
  assert.deepEqual((gone.nodes.a!.output as { body: string }).body, "nothing")
})

test("a write that was sent is not sent again: not by retry, a timeout or a restart", async () => {
  let posts = 0
  const api = await server((seen, res) => {
    posts++
    if (seen.url === "/v1/fail") res.writeHead(503).end("down")
  })
  const made = project({
    failed: flow(`  a: { type: http, connection: api, method: POST, url: /fail, body: { n: 1 }, retry: { max: 3 } }\n`),
    late: flow(`  a: { type: http, connection: api, method: POST, url: /hang, retry: { max: 3 }, timeout: 1s }\n`),
    hung: flow(`  a: { type: http, connection: api, method: POST, url: /hang, on_interrupt: rerun }\n`),
  }, config(api.url))
  const first = await made.engine()
  assert.equal((await finished(first, await start(first, "failed"))).status, "failed")
  assert.equal(posts, 1)
  const late = await start(first, "late")
  await until(() => posts === 2)
  await made.clock.advance(2000)
  assert.equal((await finished(first, late)).status, "failed")
  assert.equal(posts, 2)
  const hung = await start(first, "hung")
  await until(() => posts === 3)
  await first.close()
  const second = await made.engine()
  await second.idle(hung)
  assert.equal(second.get(hung)!.status, "waiting")
  assert.equal(second.needs()[0]!.request.kind, "interrupted")
  assert.equal(posts, 3)
  await send(second, { type: "cancel", run: hung })
})

test("cancelling aborts the request", async () => {
  let closed = false
  const api = await server((_, res) => { res.on("close", () => { closed = true }) })
  const made = project({ f: flow(`  a: { type: http, url: "${api.url}/never" }\n`) })
  const engine = await made.engine()
  const id = await start(engine, "f")
  await until(() => api.requests.length === 1)
  await send(engine, { type: "cancel", run: id })
  await until(() => closed)
  assert.ok(existsSync(join(runsDir(made.root), id, "events.ndjson")))
  assert.ok(!readFileSync(join(runsDir(made.root), id, "events.ndjson"), "utf8").includes("write_sent"))
})

test("retry names the writes it would send again, and sends them only when told to", async () => {
  let posts = 0
  const api = await server((seen, res) => {
    if (seen.method === "POST") posts++
    res.writeHead(200).end("{}")
  })
  const made = project({ f: flow(`  a: { type: http, connection: api, method: POST, url: /pay }\n  b: { type: script, run: exit 1, sandbox: false }\n`) + "edges: [ a -> b ]\n" }, config(api.url))
  const engine = await made.engine()
  const id = await start(engine, "f")
  await finished(engine, id)
  const refused = await engine.apply({ type: "retry", run: id, node: "a" })
  assert.ok(!refused.ok)
  assert.equal(refused.error, "resends_writes")
  assert.deepEqual(refused.data, [{ run: id, node: "a", request: "POST api /pay" }])
  assert.ok((await engine.apply({ type: "retry", run: id })).ok, "from the failed node nothing is sent again")
  await finished(engine, id)
  assert.equal(posts, 1)
  assert.ok((await engine.apply({ type: "retry", run: id, node: "a", resend: true })).ok)
  await finished(engine, id)
  assert.equal(posts, 2)
})
