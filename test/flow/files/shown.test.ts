import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createServer } from "node:http"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import type { Notification } from "../../../src/flow/host/notify.ts"
import type { ShownFile } from "../../../src/flow/types.ts"
import { MAIN as CLI } from "../cli/helpers.ts"
import { CONFIG, project as hosted, run } from "../host/helpers.ts"
import { project, send, start, until } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64")

const FLOW = `version: 1
inputs:
  scan: { type: string, personal: true }
  extra: { type: string, default: "" }
nodes:
  make: { type: script, run: "printf report > report.txt", artifacts: [report.txt] }
  ask:
    type: human
    prompt: Look and decide
    show: ["{{ nodes.make.artifacts }}", "{{ inputs.scan }}", "{{ inputs.extra }}", in/a.svg, in/b.html, in/dot.png, in/gone.pdf, ../secret.txt, in/out, in, in/big.bin]
edges: [make -> ask]
`

function setup(flow = FLOW) {
  const p = project({ f: flow })
  p.write("in/Jane Roe.txt", "scan of Jane Roe")
  p.write("in/a.svg", "<svg onload='alert(1)'/>")
  p.write("in/b.html", "<script>alert(1)</script>")
  p.write("in/big.bin", "")
  truncateSync(join(p.root, "in/big.bin"), 26 * 1024 * 1024)
  writeFileSync(join(p.root, "in/dot.png"), png)
  writeFileSync(join(p.base, "secret.txt"), "not yours")
  symlinkSync(join(p.base, "secret.txt"), join(p.root, "in/out"))
  return p
}

async function asked(p: ReturnType<typeof setup>, inputs: Record<string, string> = { scan: "in/Jane Roe.txt" }) {
  const engine = await p.engine()
  const id = await start(engine, "f", inputs)
  await until(() => engine.needs().length)
  return { engine, id, need: engine.needs()[0]! }
}

const byPath = (shown: ShownFile[], path: string) => shown.find((f) => f.path.endsWith(path))!

describe("files beside a question", () => {
  test("the question lists them with type, size and hash, and is asked whatever is wrong with one", async () => {
    const { need } = await asked(setup())
    const shown = need.request.shown!
    assert.equal(shown.length, 10, "the empty entry gives nothing")
    assert.deepEqual([shown[0]!.name, shown[0]!.kept, shown[0]!.size, shown[0]!.type], ["report.txt", true, 6, "text/plain"])
    assert.match(shown[0]!.sha256!, /^[0-9a-f]{64}$/)
    assert.deepEqual([shown[1]!.name, shown[1]!.path], ["Jane Roe.txt", "in/Jane Roe.txt"])
    assert.deepEqual(["a.svg", "b.html", "dot.png"].map((n) => byPath(shown, n).type), ["image/svg+xml", "text/html", "image/png"])
    assert.deepEqual(byPath(shown, "gone.pdf"), { name: "gone.pdf", path: "in/gone.pdf", missing: true })
    assert.match(byPath(shown, "secret.txt").why!, /must not use \.\./)
    assert.match(byPath(shown, "in/out").why!, /leaves the project/)
    assert.equal(shown.find((f) => f.path === "in")!.missing, true)
    assert.deepEqual([byPath(shown, "big.bin").size, byPath(shown, "big.bin").sha256], [26 * 1024 * 1024, undefined])
  })

  test("fields that were read with doubt are named, and what is no field is left out", async () => {
    const flow = (uncertain: string) => `version: 1
nodes:
  read: { type: set, values: { doubt: [total, vendor, total, 3] } }
  ask: { type: human, prompt: ok, uncertain: ${uncertain}, fields: { total: { type: number }, due: { type: string } } }
edges: [read -> ask]
`
    const { need } = await asked(project({ f: flow('"{{ nodes.read.output.doubt }}"') }) as ReturnType<typeof setup>, {})
    assert.deepEqual(need.request.uncertain, ["total"])
    const both = await asked(project({ f: flow('[due, "{{ nodes.read.output.doubt }}", "{{ nodes.read.output.none }}"]') }) as ReturnType<typeof setup>, {})
    assert.deepEqual(both.need.request.uncertain, ["due", "total"])
    const wrong = project({ f: flow("[totl]") })
    assert.match(loadFlows(wrong.root, loadConfig(wrong.root).config)[0]!.problems[0]!.message, /no field "totl".*total/)
  })

  test("a pipe is not waited on", { skip: spawnSync("mkfifo", ["--version"]).status !== 0 }, async () => {
    const p = project({ f: "version: 1\nnodes:\n  ask: { type: human, prompt: ok, show: [pipe] }\n" })
    execFileSync("mkfifo", [join(p.root, "pipe")])
    const { need } = await asked(p as ReturnType<typeof setup>, {})
    assert.equal(need.request.shown![0]!.missing, true)
  })

  test("served by number only, never as a page, and marked when the bytes are others", async () => {
    const p = setup()
    const { engine, id, need } = await asked(p)
    const web = await serve(p.root)
    const get = (n: string | number, more = {}) => call(web, `/api/flow/runs/${id}/shown/ask/${n}`, more)
    const at = (path: string) => need.request.shown!.findIndex((f) => f.path.endsWith(path))

    const first = await get(0)
    assert.equal(first.body, "report")
    assert.equal(first.headers["content-type"], "text/plain; charset=utf-8")
    assert.equal(first.headers["content-security-policy"], "sandbox; default-src 'none'; frame-ancestors 'none'")
    assert.deepEqual([first.headers["x-content-type-options"], first.headers["cache-control"], first.headers["x-changed"]], ["nosniff", "no-store", undefined])
    assert.equal((await get(at("dot.png"))).headers["content-type"], "image/png")
    for (const name of ["a.svg", "b.html"]) {
      const answer = await get(at(name))
      assert.equal(answer.headers["content-type"], "application/octet-stream", name)
      assert.match(String(answer.headers["content-disposition"]), /^attachment/)
    }
    assert.equal((await get(at("in/out"))).status, 404)
    assert.equal((await get(at("secret.txt"))).status, 404)
    assert.equal((await get(at("big.bin"))).status, 413)
    assert.equal((await get(99)).status, 404)
    for (const bad of ["..%2F..%2Fsecret.txt", "-1", "1e0"]) assert.equal((await get(bad)).status, 400, bad)
    assert.equal((await get(0, { headers: { authorization: undefined } })).status, 401)

    const needs = async () => (await call(web, "/api/flow/needs")).json.needs[0].request.shown as ShownFile[]
    assert.ok((await needs()).every((f) => !f.changed))
    p.write("in/Jane Roe.txt", "<b>another</b>")
    const replaced = await get(1)
    assert.deepEqual([replaced.body, replaced.headers["x-changed"]], ["<b>another</b>", "1"])
    assert.equal((await needs())[1]!.changed, true)
    assert.equal((await needs())[0]!.changed, undefined)

    // Swapped for a link out of the project after it was looked at.
    rmSync(join(p.root, "in/Jane Roe.txt"))
    symlinkSync(join(p.base, "secret.txt"), join(p.root, "in/Jane Roe.txt"))
    assert.equal((await get(1)).status, 404)
    assert.equal((await needs())[1]!.changed, true)

    // After the answer, the last question still shows its files.
    await send(engine, { type: "decide", run: id, node: "ask", choice: "approve", visit: 1, by: "owner", fields: {} })
    await engine.idle(id)
    assert.equal((await get(0)).body, "report")
  })

  test("a restart keeps what was listed, and each item of a list has its own", async () => {
    const p = project({ f: `version: 1\nnodes:\n  ask: { type: human, for_each: "['a', 'b']", prompt: "{{ item }}", show: ["in/{{ item }}.txt"] }\n` })
    p.write("in/a.txt", "A")
    p.write("in/b.txt", "B")
    const { engine, id } = await asked(p as ReturnType<typeof setup>, {})
    await until(() => engine.needs().length === 2)
    await engine.close()
    p.write("in/b.txt", "B2")
    const web = await serve(p.root)
    const b = await call(web, `/api/flow/runs/${id}/shown/ask/0?index=1`)
    assert.deepEqual([b.body, b.headers["x-changed"]], ["B2", "1"])
    assert.equal((await call(web, `/api/flow/runs/${id}/shown/ask/0`)).status, 404)
  })

  test("a called flow shows what its caller kept", async () => {
    const p = project({
      top: `version: 1\nnodes:\n  make: { type: script, run: "printf kept > k.txt", artifacts: [k.txt] }\n  sub: { type: flow, flow: child, inputs: { doc: "{{ nodes.make.artifacts }}" } }\nedges: [make -> sub]\n`,
      child: `version: 1\ninputs:\n  doc: { type: json }\nnodes:\n  ask: { type: human, prompt: ok, show: ["{{ inputs.doc }}"] }\n`,
    })
    const engine = await p.engine()
    await start(engine, "top")
    await until(() => engine.needs().length)
    const need = engine.needs()[0]!
    const web = await serve(p.root)
    assert.equal((await call(web, `/api/flow/runs/${need.run}/shown/ask/0`)).body, "kept")
  })

  test("a notification says how many files and names none", async (t) => {
    const bodies: string[] = []
    const server = createServer((req, res) => {
      let body = ""
      req.on("data", (chunk) => { body += chunk })
      req.on("end", () => { bodies.push(body); res.writeHead(204).end() })
    })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    t.after(() => { server.close(); server.closeAllConnections() })
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const p = hosted(t, { f: FLOW }, `${CONFIG}notify:\n  - { on: [needs], url: "${url}" }\n`)
    p.write("in/Jane Roe.txt", "scan")
    const host = await p.host()
    await run(host, "f", { scan: "in/Jane Roe.txt" })
    await until(() => bodies.length)
    assert.equal((JSON.parse(bodies[0]!) as Notification).files, 10)
    assert.doesNotMatch(bodies[0]!, /Jane|report|in\//)
  })

  test("the terminal lists them with path and size", async () => {
    const p = setup()
    const { engine, id } = await asked(p)
    await engine.close()
    p.write("in/a.svg", "<svg/>")
    const cli = (...args: string[]) => execFileSync(process.execPath, [CLI, ...args], { cwd: p.root, encoding: "utf8", timeout: 60_000 })
    const out = cli("show", id, "ask")
    assert.match(out, /report\.txt {2}\(6 B\)/)
    assert.match(out, /\.flows\/runs\/.*report\.txt/)
    assert.match(out, /in\/a\.svg {2}\(.*changed since the question was asked\)/)
    assert.match(out, /in\/gone\.pdf {2}\(missing\)/)
    assert.match(cli("needs"), /files to look at:/)
  })

  test("`show` is at most 12 entries of text", () => {
    const problems = (show: string) => {
      const p = project({ f: `version: 1\nnodes:\n  ask: { type: human, prompt: ok, show: ${show} }\n` })
      return loadFlows(p.root, loadConfig(p.root).config)[0]!.problems.map((x) => x.message).join("; ")
    }
    assert.match(problems(JSON.stringify(Array(13).fill("a"))), /at most 12/)
    assert.match(problems("[{ a: 1 }]"), /needs a list of files/)
    assert.match(problems('["{{ nodes.nope.output }}"]'), /nope/)
    assert.equal(problems("in/a.txt"), "")
  })
})
