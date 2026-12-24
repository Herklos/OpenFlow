// Needs a real opencode: OPENFLOW_OPENCODE_BIN=/path/to/opencode node --test <this file>. The model is spikes/lib/mockllm.mjs,
// behind a proxy that notes which tools each request offered it.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { openGrant } from "../../../src/flow/gateway/grant.ts"
import { createProviders } from "../../../src/flow/providers/index.ts"
import { Engine } from "../../../src/flow/run/index.ts"
import type { AgentProvider } from "../../../src/flow/types.ts"
import { FAKE } from "../connect/helpers.ts"
import { tempRoot } from "../providers/helpers.ts"
import { send, start, until } from "../run/helpers.ts"
import { events } from "./helpers.ts"

const bin = process.env.OPENFLOW_OPENCODE_BIN
const repo = fileURLToPath(new URL("../../..", import.meta.url))
const skip = !bin

type Asked = { script: string; tools: string[] }
const asked: Asked[] = []
let root = "", received = "", providers: Map<string, AgentProvider>, engine: Engine
const cleanups: (() => void | Promise<void>)[] = []

const agent = (prompt: string, more = "") => `{ type: agent, provider: o, prompt: '${prompt}'${more} }`

before(async () => {
  if (skip) return
  const mock = spawn(process.execPath, [`${repo}spikes/lib/mockllm.mjs`, "0"], { stdio: ["ignore", "pipe", "ignore"] })
  cleanups.push(() => void mock.kill())
  const port = await new Promise<number>((resolve) => mock.stdout.on("data", (d) => resolve(Number(/mockllm (\d+)/.exec(String(d))![1]))))
  const proxy = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => { body += c })
    req.on("end", async () => {
      const sent = body ? JSON.parse(body) : {}
      const user = [...sent.messages ?? []].reverse().find((m) => m.role === "user")
      if (user) asked.push({ script: JSON.stringify(user.content), tools: (sent.tools ?? []).map((t: any) => t.function.name) })
      const answer = await fetch(`http://127.0.0.1:${port}${req.url}`, { method: req.method, body: body || undefined, headers: { "content-type": "application/json" } })
      res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json" })
      res.end(await answer.text())
    })
  })
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r))
  cleanups.push(() => { proxy.closeAllConnections(); proxy.close() })
  root = tempRoot({ after: (fn: () => void) => cleanups.push(fn) } as never)
  received = `${root}/received.log`
  const config = JSON.parse(readFileSync(`${repo}spikes/opencode.fixture.jsonc`, "utf8"))
  writeFileSync(`${root}/opencode.jsonc`, JSON.stringify(config))
  const files: Record<string, string> = {
    ".flows/config.yaml": `version: 1
providers: { o: { type: opencode, model: fakea/m1, agent: build } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new, ${JSON.stringify(received)}] }
`,
    // Both at once in one folder: the second asks for a tool that only the first was given.
    ".flows/flows/two.yaml": `version: 1
nodes:
  reader: ${agent('STALL 1500 CALL notes_echo {"text":"from-reader"}', ", connections: [{ name: notes, tools: [echo] }]")}
  other: ${agent('STALL 1500 CALL notes_echo {"text":"from-other"}', ", connections: [{ name: notes, tools: [one_text] }]")}
  plain: ${agent('STALL 1500 CALL notes_echo {"text":"from-plain"}')}
`,
    ".flows/flows/asks.yaml": `version: 1
nodes:
  write: ${agent('CALL notes_add_note {"title":"kept"}', ", idle_timeout: 5s, connections: [{ name: notes, write: ask }]")}
`,
    ".flows/flows/tree.yaml": `version: 1
nodes:
  build: ${agent('CALL notes_one_text {}', ", isolation: worktree, connections: [notes]")}
`,
  }
  const { mkdirSync } = await import("node:fs")
  mkdirSync(`${root}/.flows/flows`, { recursive: true })
  for (const [path, text] of Object.entries(files)) writeFileSync(`${root}/${path}`, text)
  const { execFileSync } = await import("node:child_process")
  writeFileSync(`${root}/.gitignore`, ".flows/runs/\n.flows/state/\nreceived.log\n")
  for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "base"]]) execFileSync("git", args, { cwd: root })
  const home = `${root}/.flows/state/home`
  const env = { PATH: process.env.PATH, OPENFLOW_OPENCODE_BIN: bin, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_DATA_HOME: `${home}/.local/share`, XDG_STATE_HOME: `${home}/.local/state`, XDG_CACHE_HOME: `${home}/.cache`, OPENCODE_DISABLE_AUTOUPDATE: "1", FAKEA_KEY: "x", FAKEB_KEY: "x", MOCK_URL: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}/v1` }
  providers = createProviders(loadConfig(root).config, { root, env })
  engine = new Engine({ root, config: () => loadConfig(root).config, providers })
  await engine.open()
}, { timeout: 60_000 })

after(async () => {
  await engine?.close()
  for (const provider of providers?.values() ?? []) await provider.close?.()
  for (const fn of cleanups.reverse()) await fn()
})

const calls = () => (existsSync(received) ? readFileSync(received, "utf8").trim().split("\n") : [])
const text = (run: string, node: string) => (engine.get(run)!.nodes[node]!.output as { text: string }).text
const mine = (run: string) => events(root, run).filter((e) => e.type === "tool_called")

test("live: each session is offered its own tools, and only calls those", { skip, timeout: 180_000 }, async () => {
  const run = await start(engine, "two")
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded", JSON.stringify(engine.get(run)!.nodes))
  const offered = (mark: string) => asked.find((a) => a.script.includes(mark))!.tools.filter((t) => t.startsWith("notes_"))
  assert.deepEqual(offered("from-reader"), ["notes_echo"])
  assert.deepEqual(offered("from-other"), ["notes_one_text"])
  assert.deepEqual(offered("from-plain"), [])
  assert.match(text(run, "reader"), /from-reader/)
  assert.doesNotMatch(text(run, "other"), /args/)
  assert.doesNotMatch(text(run, "plain"), /args/)
  console.log("other:", text(run, "other").slice(0, 200), "| plain:", text(run, "plain").slice(0, 200))
  assert.deepEqual(calls(), ["echo"])
  assert.deepEqual(mine(run).map((e) => [e.data.node, e.data.tool, e.data.ok]), [["reader", "echo", true]])
})

test("live: a write waits for a person past the idle time, then is made", { skip, timeout: 180_000 }, async () => {
  const run = await start(engine, "asks")
  await until(() => engine.get(run)!.nodes.write!.request, 60_000)
  assert.deepEqual(engine.get(run)!.nodes.write!.request!.call!.arguments, { title: "kept" })
  await new Promise((r) => setTimeout(r, 12_000))
  assert.ok(!calls().includes("add_note"))
  await send(engine, { type: "decide", run, node: "write", choice: "allow" })
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded", JSON.stringify(engine.get(run)!.nodes))
  assert.ok(calls().includes("add_note"))
})

test("live: a node in a worktree has its tools too", { skip, timeout: 180_000 }, async () => {
  const run = await start(engine, "tree")
  await engine.idle(run)
  assert.equal(engine.get(run)!.status, "succeeded", JSON.stringify(engine.get(run)!.nodes))
  assert.deepEqual(mine(run).map((e) => [e.data.tool, e.data.ok]), [["one_text", true]])
})

test("live: a continued session gets the tools of the new attempt, not the old ones", { skip, timeout: 180_000 }, async () => {
  const hooks = { sending: () => {}, called: () => {}, log: () => {}, ask: async () => ({ allow: false }) }
  let session: string | undefined
  for (const [n, tools] of [["echo"], ["one_text"]].entries()) {
    const grant = await openGrant({ root, config: loadConfig(root).config, grants: [{ name: "notes", tools, write: "refuse" }], signal: new AbortController().signal, hooks })
    try {
      const mark = `attempt-${n}`
      const result = await providers.get("o")!.run({
        run: "r", node: "n", visit: 1, attempt: n + 1, title: "t", cwd: root, root, env: {}, options: {}, isolated: false, session,
        prompt: `${mark} CALL notes_${tools[0]} {"text":"${mark}"}`, gateway: { url: grant.url, token: grant.token },
      }, () => {}, new AbortController().signal)
      session = result.session
      assert.match(result.text, /text from outside/)
      assert.deepEqual(asked.findLast((a) => a.script.includes(mark))!.tools.filter((t) => t.startsWith("notes_")), [`notes_${tools[0]}`])
    } finally {
      await grant.close()
    }
  }
})
