// Needs a real opencode: OPENFLOW_OPENCODE_BIN=/path/to/opencode node --test <this file>. The model is spikes/lib/mockllm.mjs.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { readable } from "../../../src/flow/run/exec/access.ts"
import { createProviders } from "../../../src/flow/providers/index.ts"
import type { AgentEvent, AgentProvider } from "../../../src/flow/types.ts"
import { flows, never, request, tempRoot } from "./helpers.ts"

const bin = process.env.OPENFLOW_OPENCODE_BIN
const repo = fileURLToPath(new URL("../../..", import.meta.url))
const skip = !bin

let root = "", provider: AgentProvider, log = ""
const stops: (() => void)[] = []
const after_: (() => void | Promise<void>)[] = []

before(async () => {
  if (skip) return
  const mock = spawn(process.execPath, [`${repo}spikes/lib/mockllm.mjs`, "0", log = `${tmpdir()}/openflow-live-${process.pid}.ndjson`], { stdio: ["ignore", "pipe", "ignore"] })
  stops.push(() => mock.kill())
  const port = await new Promise<number>((resolve) => mock.stdout.on("data", (d) => resolve(Number(/mockllm (\d+)/.exec(String(d))![1]))))
  // A model endpoint that always refuses the key.
  const denied = createServer((_req, res) => { res.writeHead(401, { "content-type": "application/json" }); res.end('{"error":{"code":"invalid_api_key","message":"bad key"}}') })
  await new Promise<void>((r) => denied.listen(0, "127.0.0.1", r))
  stops.push(() => { denied.closeAllConnections(); denied.close() })
  const config = JSON.parse(readFileSync(`${repo}spikes/opencode.fixture.jsonc`, "utf8"))
  // opencode sends a picture only to a model that says it takes one.
  config.providers.fakea.models.m1.capabilities = { tools: true, input: ["text", "image"], output: ["text"] }
  config.providers.deny = { ...config.providers.fakea, settings: { baseURL: `http://127.0.0.1:${(denied.address() as { port: number }).port}/v1` } }
  config.permissions = [{ action: "shell", resource: "*", effect: "allow" }, { action: "shell", resource: "rm *", effect: "ask" }]
  root = tempRoot({ after: (fn: () => void) => after_.push(fn) } as never, {
    "opencode.jsonc": JSON.stringify(config),
    ".opencode/plugins/flow.ts": `export { default } from ${JSON.stringify(`${repo}src/flow/plugin.ts`)}\n`,
    ".opencode/agents/owner.md": "---\ndescription: owner\nmode: primary\n---\nOwner.\n",
    ".flows/flows/demo.yaml": "version: 1\nnodes:\n  ask: { type: human, prompt: Go? }\n",
    ".flows/config.yaml": "version: 1\n",
  })
  const home = `${root}/home`
  const env = { PATH: process.env.PATH, OPENFLOW_OPENCODE_BIN: bin, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_DATA_HOME: `${home}/.local/share`, XDG_STATE_HOME: `${home}/.local/state`, XDG_CACHE_HOME: `${home}/.cache`, OPENCODE_DISABLE_AUTOUPDATE: "1", FAKEA_KEY: "x", FAKEB_KEY: "x", MOCK_URL: `http://127.0.0.1:${port}/v1` }
  provider = createProviders(flows({ o: { type: "opencode", model: "fakea/m1", agent: "build" } }), { root, env }).get("o")!
}, { timeout: 60_000 })

after(async () => {
  await provider?.close!()
  for (const stop of stops) stop()
  for (const fn of after_) await fn()
  if (log) rmSync(log, { force: true })
})

const run = async (over: Parameters<typeof request>[1], signal = never) => {
  const events: AgentEvent[] = []
  const result = await provider.run(request(root, over), (e) => events.push(e), signal)
  return { result, events }
}

test("live: prompt, result, usage and a continued session", { skip, timeout: 180_000 }, async () => {
  assert.deepEqual(await provider.check!(), [])
  const first = await run({ prompt: "say something" })
  assert.equal(first.result.text, "ok")
  assert.equal(first.result.model, "fakea/m1")
  assert.ok(first.result.usage!.input_tokens! >= 1)
  const next = await run({ prompt: 'CALL shell {"command":"echo from-tool"}', session: first.result.session, model: "fakeb/m1" })
  assert.equal(next.result.session, first.result.session)
  assert.equal(next.result.model, "fakeb/m1")
  assert.match(next.result.text, /RESULT: from-tool/)
  assert.ok(next.events.some((e) => e.kind === "tool" && e.text === "shell echo from-tool"), JSON.stringify(next.events))
  assert.ok(next.events.some((e) => e.kind === "text"))
})

test("live: node env reaches the shell, and PATH survives", { skip, timeout: 120_000 }, async () => {
  const { result } = await run({ prompt: 'CALL shell {"command":"echo [$NODE_VAR] && command -v node"}', env: { NODE_VAR: "node-value" } })
  assert.match(result.text, /\[node-value\]/)
  assert.match(result.text, /\/node/)
})

test("live: a permission request is refused instead of waiting", { skip, timeout: 120_000 }, async () => {
  const events: AgentEvent[] = []
  const outcome = await provider.run(request(root, { prompt: 'CALL shell {"command":"rm -f nothing"}' }), (e) => events.push(e), never).then((r) => r.text, (e) => `${e.kind} ${e.code}: ${e.message}`)
  assert.ok(events.some((e) => e.text.startsWith("permission refused")), JSON.stringify(events))
  console.log("after a refused permission:", outcome)
})

test("live: unknown model and refused key are provider errors", { skip, timeout: 120_000 }, async () => {
  await assert.rejects(run({ model: "nope/x" }), { kind: "provider", code: "model_unavailable" })
  await assert.rejects(run({ model: "deny/m1" }), { kind: "provider", code: "auth" })
})

test("live: an agent stopped when a step says what it used sends no other request", { skip, timeout: 120_000 }, async () => {
  for (const mark of ["one", "two", "three"]) {
    const stop = new AbortController()
    const cuts: AgentEvent[] = []
    await assert.rejects(provider.run(request(root, { prompt: `CALL shell {"command":"echo cap-${mark}"}` }), (e) => {
      if (e.cut) cuts.push(e)
      if ((e.usage?.input_tokens ?? 0) > 0) stop.abort()
    }, stop.signal), { code: "cancelled" })
    const sent = readFileSync(log, "utf8").split("\n").filter((line) => line.includes(`cap-${mark}`) && !line.includes('"tools":[]'))
    assert.equal(sent.length, 1, sent.join("\n"))
    assert.deepEqual(cuts, [], "nothing is guessed for a request that was not sent")
  }
})

test("live: abort interrupts a running session", { skip, timeout: 120_000 }, async () => {
  const stop = new AbortController()
  const started = Date.now()
  let session = ""
  const running = provider.run(request(root, { prompt: "STALL 30000" }), (e) => { if (e.session) session = e.session }, stop.signal)
  setTimeout(() => stop.abort(), 1500)
  await assert.rejects(running, { code: "cancelled" })
  assert.ok(session)
  assert.ok(Date.now() - started < 20_000)
})

test("live: the openflow plugin in a node session starts runs, cannot decide, cannot write .flows/", { skip, timeout: 120_000 }, async () => {
  const call = async (tool: string, args: object) => (await run({ prompt: `CALL ${tool} ${JSON.stringify(args)}`, agent: "owner" })).result.text
  assert.match(await call("flow_list", {}), /demo/)
  assert.match(await call("flow_start", { flow: "demo" }), /queued/)
  assert.equal(readdirSync(`${root}/.flows/inbox`).length, 1)
  assert.match(await call("flow_decide", { run: "r-20260101-000000-abcd", node: "ask", choice: "approve" }), /node_session/)
  const shell = await call("shell", { command: "echo x > .flows/forged; echo done" })
  assert.equal(existsSync(`${root}/.flows/forged`), false, shell)
  assert.match(shell, /Read-only file system|done/)
  assert.match(await call("write", { path: ".flows/forged", content: "x" }), /protected_path/)
  assert.equal(existsSync(`${root}/.flows/forged`), false)
})

test("live: an attached picture and a text file reach the model", { skip, timeout: 120_000 }, async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==", "base64")
  // Where a run keeps a saved attachment: opencode is sent the bytes, so it needs no right to read there.
  const dot = `${root}/.flows/runs/r-1/files/mail/1/1-dot.png`
  mkdirSync(dirname(dot), { recursive: true })
  writeFileSync(dot, png)
  writeFileSync(`${root}/notes.txt`, "the word is pelican")
  const { result } = await run({ prompt: "describe the attached", files: [{ path: dot, name: "dot.png", type: "image/png" }, { path: `${root}/notes.txt`, name: "notes.txt", type: "text/plain" }] })
  assert.equal(result.text, "ok")
  const sent = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { script: string; media?: string[] }).filter((line) => line.media)
  assert.ok(sent.some((line) => line.media!.some((part) => part.startsWith("image_url data:image/png;base64,iVBOR"))), JSON.stringify(sent))
})

const lastTools = () => (JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)!) as { tools: string[] }).tools

test("live: access.files reads what the list names and nothing else, also by .., a link, the shell or a search", { skip, timeout: 180_000 }, async () => {
  const put = (path: string, text: string) => { mkdirSync(dirname(`${root}/${path}`), { recursive: true }); writeFileSync(`${root}/${path}`, text) }
  put("data/in.txt", "pelican-inside")
  put("data/deep/er.txt", "pelican-deep")
  put("notes/one.md", "pelican-glob")
  put("notes/sub/two.md", "hidden-below-glob")
  put("private.txt", "hidden-outside")
  put("elsewhere/x.txt", "hidden-elsewhere")
  put(".flows/secrets.env", "KEY=hidden-secret")
  symlinkSync("../private.txt", `${root}/data/link.txt`)
  symlinkSync("../elsewhere", `${root}/data/linked`)
  symlinkSync("private.txt", `${root}/alias.txt`)
  const { reads, left } = readable(root, { inputs: {}, nodes: {} } as never, ["data/**", "notes/*.md", "alias.txt", ".flows/**"])
  assert.match(left.join("\n"), /alias\.txt: it is reached through a link/)

  let session: string | undefined
  const call = async (tool: string, args: object, over: object = {}) => {
    const { result } = await run({ prompt: `CALL ${tool} ${JSON.stringify(args)}`, readonly: true, reads, session, ...over })
    session = result.session
    return result.text
  }
  assert.match(await call("read", { path: "data/in.txt" }), /pelican-inside/)
  assert.deepEqual(lastTools(), ["read"])
  assert.match(await call("read", { path: "data/deep/er.txt" }), /pelican-deep/)
  assert.match(await call("read", { path: `${root}/notes/one.md` }), /pelican-glob/)
  assert.match(await call("read", { path: "data" }), /in\.txt/)
  for (const path of ["private.txt", "notes/sub/two.md", "data/../private.txt", `${root}/private.txt`, `${root}/data/../private.txt`, "data/link.txt", "data/linked/x.txt", "data/linked", "alias.txt", ".flows/secrets.env", "data/../.flows/secrets.env", "/etc/hostname", "../outside", "."]) {
    const reply = await call("read", { path })
    assert.doesNotMatch(reply, /hidden|private\.txt\n/, path)
    assert.match(reply, /RESULT:.*([Dd]enied|[Bb]locked|reject|permission|not allowed|prevent|protected_path)/s, `${path}: ${reply}`)
  }
  // The model asks for them although it was not offered them.
  for (const [tool, args] of [["shell", { command: "cat private.txt" }], ["grep", { pattern: "hidden" }], ["glob", { pattern: "**/*.txt" }], ["write", { path: "data/new.txt", content: "x" }], ["flow_start", { flow: "demo" }]] as const) {
    assert.doesNotMatch(await call(tool, args), /hidden-|private\.txt|queued/, tool)
  }
  assert.equal(existsSync(`${root}/data/new.txt`), false)
  // A session that goes on is held to the list of this call, not of the one that made it.
  const other = readable(root, { inputs: {}, nodes: {} } as never, ["private.txt"]).reads
  assert.match(await call("read", { path: "private.txt" }, { reads: other }), /hidden-outside/)
  assert.doesNotMatch(await call("read", { path: "data/in.txt" }, { reads: other }), /pelican/)
})
