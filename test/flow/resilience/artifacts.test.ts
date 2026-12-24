// `artifacts`: what is copied, what is refused, how it is served and listed. And `idle_timeout`.
import assert from "node:assert/strict"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { test } from "node:test"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { finished, project, start } from "../run/helpers.ts"

const KEEP = `
version: 1
nodes:
  make:
    type: script
    sandbox: false
    run: |
      mkdir -p out
      printf '<script>alert(1)</script>' > out/{{ item }}.html
      printf '<svg/>' > out/{{ item }}.svg
      printf 'png' > out/{{ item }}.png
      printf 'report %s' {{ item }} > out/report.txt
      ln -sf /etc/hostname out/link.txt
    artifacts: ["out/{{ item }}.*", "out/report.txt", "out/link.txt"]
    for_each: { items: "['one', 'two']", max_parallel: 1 }
`

test("files are kept per item, links are not followed, and the route never lets a page run", async (t) => {
  const p = project({ f: KEEP })
  const e = await p.engine()
  const id = await start(e, "f")
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const names = run.nodes.make!.artifacts!.map((a) => `${a.index}:${a.name}`)
  assert.deepEqual(names, ["0:out/one.html", "0:out/one.png", "0:out/one.svg", "0:out/report.txt", "1:out/report.txt", "1:out/two.html", "1:out/two.png", "1:out/two.svg"])
  assert.ok(!names.some((n) => n.includes("link")))

  const web = await startFlowWeb({ root: p.root })
  t.after(() => web.close())
  // Raw requests, so that `..` reaches the server as written.
  const get = (path: string, token = web.token) => new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((done, fail) => {
    request({ host: "127.0.0.1", port: web.port, path: `/api/flow/runs/${id}/files/${path}`, headers: { authorization: `Bearer ${token}` } }, (res) => {
      let body = ""
      res.setEncoding("utf8").on("data", (c) => { body += c }).on("end", () => done({ status: res.statusCode!, headers: res.headers, body }))
    }).on("error", fail).end()
  })
  const second = await get("make/out/report.txt?index=1")
  assert.equal(second.body, "report two")
  assert.equal(second.headers["x-content-type-options"], "nosniff")
  assert.match(String(second.headers["content-disposition"]), /^inline/)
  assert.equal((await get("make/1.0/out/report.txt")).body, "report one")
  assert.match(String((await get("make/out/one.png")).headers["content-type"]), /^image\/png/)
  for (const file of ["make/out/one.html", "make/out/one.svg"]) {
    const reply = await get(file)
    assert.equal(reply.headers["content-type"], "application/octet-stream")
    assert.match(String(reply.headers["content-disposition"]), /^attachment/)
    assert.match(String(reply.headers["content-security-policy"]), /sandbox/)
  }
  for (const path of ["make/../../../config.yaml", "make/..%2F..%2Fevents.ndjson", "make/%2e%2e/events.ndjson", "make/out/nothing", "other/out/one.png"]) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get("make/out/one.png", "wrong-token-wrong-token")).status, 401)
})

test("a file over the limit fails the node and says what to do", async () => {
  const p = project({ f: `
version: 1
nodes:
  make: { type: script, sandbox: false, run: "head -c 21000000 /dev/zero > big.bin", artifacts: [big.bin] }
` })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "failed")
  assert.match(run.error!.message, /big\.bin is 20\.0 MB, over the 20\.0 MB limit.*leave it out/)
  assert.ok(!existsSync(join(p.root, ".flows/runs", run.id, "files/make/1/big.bin")))
})

test("openflow files lists them and copies them, two items apart", (t) => {
  const p = cliProject(t, { f: KEEP })
  assert.equal(p.cli(["run", "f"]).code, 0)
  const listed = p.cli(["files", "last"])
  assert.match(listed.out, /make item 0 {2}out\/report\.txt {2}10 B/)
  assert.equal(p.cli(["files", "last", "--copy", "got"]).code, 0)
  assert.equal(readFileSync(join(p.root, "got/make/1/out/report.txt"), "utf8"), "report two")
  rmSync(join(p.root, "got"), { recursive: true })
})

test("idle_timeout stops a quiet script, not one that keeps printing", async () => {
  const p = project({ f: `
version: 1
nodes:
  busy: { type: script, sandbox: false, idle_timeout: 600ms, run: "for i in 1 2 3 4 5 6; do echo $i; sleep 0.2; done" }
  quiet: { type: script, sandbox: false, idle_timeout: 300ms, run: "sleep 20" }
edges:
  - busy -> quiet
` })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.nodes.busy!.status, "succeeded")
  assert.equal(run.nodes.quiet!.error!.code, "idle")
  assert.match(run.nodes.quiet!.error!.message, /no output for 300ms/)
})

test("idle_timeout stops a silent agent and the retry is taken", async () => {
  const p = project({ f: `
version: 1
nodes:
  work: { type: agent, provider: fake, prompt: go, idle_timeout: 100ms, retry: { max: 1, delay_ms: 0 } }
` })
  p.fake.script = (_, call) => (call === 1 ? "hang" : "ok")
  const e = await p.engine()
  const id = await start(e, "f")
  await new Promise((r) => setTimeout(r, 300))
  const run = await finished(e, id)
  assert.equal(run.status, "succeeded")
  assert.equal(run.nodes.work!.attempts[0]!.error!.code, "idle")
})
