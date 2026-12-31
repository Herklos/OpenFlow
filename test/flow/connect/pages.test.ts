import assert from "node:assert/strict"
import type { ServerResponse } from "node:http"
import { join } from "node:path"
import { test } from "node:test"
import { linkNext } from "../../../src/flow/connect/pages.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { runsDir } from "../../../src/flow/run/journal.ts"
import { finished, project, send, start, until } from "../run/helpers.ts"
import { absent, everything, json, server, type Seen } from "./helpers.ts"

process.env.PAGES_TEST_TOKEN = "tok-pages-secret-123456"
const SECRET = process.env.PAGES_TEST_TOKEN

const config = (url: string) => `secrets: { key: { env: PAGES_TEST_TOKEN } }
connections:
  api: { type: http, base_url: "${url}/v1", headers: { authorization: "Bearer \${{ secret.key }}" } }
`
const flow = (node: string) => `version: 1\nnodes:\n  a: ${node}\n`
const at = (seen: Seen) => new URL(seen.url, "http://x")
type Output = { status: number; body: unknown[]; pages: number; headers: Record<string, string> }

async function outcome(flows: Record<string, string>, settings?: string) {
  const made = project(flows, settings)
  const engine = await made.engine()
  return { made, engine, run: async (name: string) => finished(engine, await start(engine, name)) }
}

test("`next` in the body, absolute or relative, and in the Link header", async () => {
  let url = ""
  const api = await server((seen, res) => {
    const { pathname, searchParams } = at(seen)
    const page = Number(searchParams.get("page") ?? 1)
    if (pathname === "/v1/body") {
      const next = [`${url}/v1/body?page=2`, "body?page=3", null][page - 1]
      return void json(res, { tickets: [page], next })
    }
    const link = page < 3 ? { link: `<${url}/v1/link?page=1>; rel="prev", <?page=${page + 1}&a=b,c>; rel="next last"` } : {}
    json(res, [page], 200, link)
  })
  url = api.url
  const { made, run } = await outcome({
    body: flow(`{ type: http, connection: api, url: /body, query: { status: open }, pages: { items: body.tickets, next: body.next }, output: { type: array, items: { type: number } } }`),
    link: flow(`{ type: http, url: "${api.url}/v1/link", pages: { items: body, next: link } }`),
    either: flow(`{ type: http, url: "${api.url}/v1/link", pages: { items: body, next: "or(body.next, link)" } }`),
  }, config(api.url))
  const done = await run("body")
  const output = done.nodes.a!.output as Output
  assert.deepEqual([output.body, output.pages, output.status], [[1, 2, 3], 3, 200])
  assert.deepEqual(api.requests.map((r) => r.url), ["/v1/body?status=open", "/v1/body?page=2", "/v1/body?page=3"])
  assert.ok(api.requests.every((r) => r.headers.authorization === `Bearer ${SECRET}`))
  const log = everything(join(runsDir(made.root), done.id))
  assert.equal(log.match(/^GET /gm)?.length, 3)
  for (const name of ["link", "either"]) assert.deepEqual(((await run(name)).nodes.a!.output as Output).body, [1, 2, 3])
})

test("`query` changes the first request until one of its values is empty", async () => {
  const api = await server((seen, res) => {
    const page = Number(at(seen).searchParams.get("page"))
    json(res, { rows: page < 3 ? [`r${page}`] : [] })
  })
  const { run } = await outcome({ f: flow(`{ type: http, url: "${api.url}/rows?keep=a", query: { page: 1 }, pages: { items: body.rows, query: { page: "len(items) == 0 ? null : page + 1" }, max: 50 } }`) })
  const output = (await run("f")).nodes.a!.output as Output
  assert.deepEqual([output.body, output.pages], [["r1", "r2"], 3])
  assert.deepEqual(api.requests.map((r) => r.url), ["/rows?keep=a&page=1", "/rows?keep=a&page=2", "/rows?keep=a&page=3"])
})

test("a list that cannot be read whole fails", async () => {
  const api = await server((seen, res) => {
    const { pathname, searchParams } = at(seen)
    const page = Number(searchParams.get("page") ?? 1)
    if (pathname === "/endless") return void json(res, { items: [page], next: `endless?page=${page + 1}` })
    if (pathname === "/loop") return void json(res, { items: [], next: "loop" })
    if (pathname === "/many") return void json(res, { items: Array(6000).fill(1), next: `many?page=${page + 1}` })
    if (pathname === "/heavy") return void json(res, { items: [], pad: "x".repeat(4.9 * 1024 * 1024), next: `heavy?page=${page + 1}` })
    if (pathname === "/null") return void json(res, { items: page === 1 ? [1] : null, next: "null?page=2" })
    if (pathname === "/binary") return void res.writeHead(200, { "content-type": "application/pdf" }).end(Buffer.from([0, 255, 1]))
    if (pathname === "/number") return void json(res, { items: [], next: 7 })
    if (pathname === "/seventh") return void (page < 7 ? json(res, { items: [page], next: `seventh?page=${page + 1}` }) : json(res, {}, 500))
    json(res, { items: ["x"] })
  })
  const node = (path: string, more = "next: body.next") => flow(`{ type: http, url: "${api.url}/${path}", pages: { items: body.items, ${more} } }`)
  const { run } = await outcome({
    endless: node("endless", "next: body.next, max: 3"),
    exact: node("seventh", "next: \"page < 3 ? body.next : ''\", max: 3"),
    loop: node("loop"),
    again: node("again", 'query: { page: "1" }'),
    many: node("many"),
    heavy: node("heavy"),
    null: node("null"),
    binary: node("binary"),
    number: node("number"),
    seventh: node("seventh"),
    typed: flow(`{ type: http, url: "${api.url}/typed", pages: { items: body.items, next: body.next }, output: { type: array, items: { type: number } } }`),
  })
  const failed = async (name: string) => (await run(name)).error!
  assert.equal((await failed("endless")).code, "too_many_pages")
  assert.equal(api.requests.length, 3)
  assert.equal((await run("exact")).status, "succeeded")
  assert.equal((await failed("loop")).code, "same_page")
  assert.equal((await failed("again")).code, "same_page")
  assert.equal((await failed("many")).code, "too_large")
  assert.equal((await failed("heavy")).code, "too_large")
  assert.match((await failed("null")).message, /on page 2 "body.items" gives null/)
  assert.match((await failed("binary")).message, /no text/)
  assert.match((await failed("number")).message, /is the number 7, not text/)
  assert.equal((await failed("seventh")).code, "http_status")
  assert.equal((await failed("typed")).code, "invalid_output")
})

test("headers and secrets stay on the origin of the first address", async () => {
  const other = await server((seen, res) => json(res, { items: ["other"], ...(seen.url === "/led-to" ? { next: "led-next" } : {}) }))
  const api = await server((seen, res) => {
    if (seen.url.endsWith("/away")) return void json(res, { items: [], next: `${other.url}/steal` })
    if (seen.url.endsWith("/moved")) return void res.writeHead(302, { location: `${other.url}/moved-to` }).end()
    if (seen.url.endsWith("/led")) return void res.writeHead(302, { location: `${other.url}/led-to` }).end()
    // The server echoes the key in its next address, as some do.
    if (seen.url.endsWith("/echo")) return void json(res, { items: [seen.headers.authorization], next: `echo?k=${SECRET}` })
    json(res, { items: ["end"] })
  })
  const node = (rest: string) => flow(`{ type: http, ${rest}, pages: { items: body.items, next: body.next } }`)
  const { made, run } = await outcome({
    connected: node(`connection: api, url: /away`),
    headed: node(`url: "${api.url}/away", headers: { x-key: "\${{ secret.key }}" }`),
    bare: node(`url: "${api.url}/away"`),
    moved: node(`url: "${api.url}/moved"`),
    led: node(`url: "${api.url}/led"`),
    echo: node(`connection: api, url: /echo`),
  }, config(api.url))
  for (const name of ["connected", "headed", "bare"]) {
    const done = await run(name)
    assert.equal(done.error!.code, "bad_url", name)
    assert.match(done.error!.message, /the address of the next page is on /)
  }
  assert.equal(other.requests.length, 0)
  assert.equal((await run("moved")).status, "succeeded")
  // One answer may be redirected, as any GET; a next page there is refused, also without headers.
  const led = await run("led")
  assert.equal(led.error?.code, "bad_url")
  assert.match(led.error!.message, /the address of the next page is on .*origin of the first address/)
  assert.deepEqual(other.requests.map((r) => r.url), ["/moved-to", "/led-to"])
  const echo = await run("echo")
  assert.equal(echo.status, "succeeded")
  assert.equal(api.requests.at(-1)!.url, `/v1/echo?k=${SECRET}`)
  absent(everything(join(runsDir(made.root), echo.id)), SECRET)
})

test("a pause the server asks for is kept, a retry starts at page 1, and `timeout` is of each request", async () => {
  let busy = 0
  const held: ServerResponse[] = []
  const api = await server((seen, res) => {
    const page = Number(at(seen).searchParams.get("page") ?? 1)
    if (seen.url.startsWith("/slow") && page < 3) return void held.push(res)
    if (seen.url.startsWith("/busy") && page === 2 && !busy++) return void res.writeHead(429, { "retry-after": "2" }).end("slow down")
    json(res, { items: [page], next: page < 3 ? `?page=${page + 1}` : null })
  })
  const node = (path: string, more: string) => flow(`{ type: http, url: "${api.url}/${path}", ${more}, pages: { items: body.items, next: body.next } }`)
  const { made, engine } = await outcome({ busy: node("busy", "retry: { max: 1, delay_ms: 1 }"), slow: node("slow", "timeout: 1m") })
  const first = await start(engine, "busy")
  await until(() => engine.get(first)!.nodes.a!.status === "retrying")
  await made.clock.advance(1000)
  assert.equal(api.requests.length, 2)
  await made.clock.advance(1500)
  assert.deepEqual(((await finished(engine, first)).nodes.a!.output as Output).body, [1, 2, 3])
  assert.equal(api.requests.length, 5)
  const slow = await start(engine, "slow")
  for (let page = 1; page < 3; page++) {
    await until(() => held.length === page)
    await made.clock.advance(50_000)
    json(held[page - 1]!, { items: [page], next: `?page=${page + 1}` })
  }
  assert.equal((await finished(engine, slow)).status, "succeeded")
})

test("cancelling in the middle aborts the page and asks for no more", async () => {
  let closed = false
  const api = await server((seen, res) => {
    if (seen.url === "/a") return void json(res, { items: [1], next: "b" })
    res.on("close", () => { closed = true })
  })
  const { engine } = await outcome({ f: flow(`{ type: http, url: "${api.url}/a", pages: { items: body.items, next: body.next } }`) })
  const id = await start(engine, "f")
  await until(() => api.requests.length === 2)
  await send(engine, { type: "cancel", run: id })
  await until(() => closed)
  assert.equal(engine.get(id)!.status, "cancelled")
  assert.equal(api.requests.length, 2)
})

test("validation names what is wrong, with a path", () => {
  const made = project({
    f: `version: 1
nodes:
  a: { type: http, url: "https://example.com", method: POST, output_as: text, pages: { items: body, nxt: link, max: 2000 } }
  b: { type: http, url: "https://example.com", pages: { next: nope.x, query: { p: 2 } } }
  c: { type: http, url: "https://example.com", pages: { items: link, query: { p: "items + nodes.zz.output" } } }
`,
  })
  const problems = loadFlows(made.root, loadConfig(made.root).config).flatMap((f) => f.problems).map((p) => `${p.path}: ${p.message}`).join("\n")
  for (const expected of [
    /a\.pages: reads a list with GET/, /a\.pages: goes with `output_as: json`/, /a\.pages\.nxt: unknown key "nxt", did you mean "next"/,
    /a\.pages: needs exactly one/, /a\.pages\.max: is at most 1000/, /b\.pages\.items: is required/, /b\.pages: needs exactly one/,
    /b\.pages\.next: unknown name "nope"/, /b\.pages\.query\.p: must be an expression/, /c\.pages\.items: unknown name "link"/, /c\.pages\.query\.p: unknown node "zz"/,
  ]) assert.match(problems, expected)
  assert.equal(linkNext('<a>; rel=prev, <b?x=1,2>; title="n;,"; rel=next'), "b?x=1,2")
  assert.equal(linkNext('<a>; rel="last"'), null)
})
