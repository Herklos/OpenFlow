import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { createProviders } from "../../../src/flow/providers/index.ts"
import { start, until } from "../run/helpers.ts"
import { granted } from "./helpers.ts"

const cli = fileURLToPath(new URL("../../../src/flow/cli/main.ts", import.meta.url))

// A command provider's CLI: reads {mcp_config}, then talks to the gateway through `openflow mcp`.
const AGENT = `
const { spawnSync } = require("node:child_process")
const { readFileSync, statSync } = require("node:fs")
const file = process.argv[process.argv.indexOf("--mcp-config") + 1]
const server = JSON.parse(readFileSync(file, "utf8")).mcpServers.openflow
const lines = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: process.env.CALL || "notes_echo", arguments: { text: "over stdio", title: "asked" } } },
].map((m) => JSON.stringify(m)).join("\\n")
const env = { ...process.env, OPENFLOW_MCP_URL: server.url, OPENFLOW_MCP_TOKEN: server.headers.Authorization.slice(7) }
const run = spawnSync(process.execPath, [process.argv[2], "mcp"], { input: lines, env, encoding: "utf8" })
console.log(JSON.stringify({ file, mode: statSync(file).mode & 0o777, out: run.stdout, err: run.stderr }))
`

test("a command provider gets a config file, which goes with the attempt, and openflow mcp passes the calls on", { timeout: 60_000 }, async () => {
  const p = granted("connections: [notes]")
  const script = join(p.base, "agent.cjs")
  writeFileSync(script, AGENT)
  p.write(".flows/config.yaml", `version: 1
providers: { fake: { type: command, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(script)}, ${JSON.stringify(cli)}, --mcp-config, "{mcp_config}"], prompt: stdin, result: text, sandbox: false } }
secrets: { tok: { env: GATEWAY_TEST_TOKEN } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(fileURLToPath(new URL("../connect/fake-stdio.ts", import.meta.url)))}] }
`)
  const providers = createProviders(loadConfig(p.root).config, { root: p.root, env: { ...process.env } })
  const engine = await p.engine({ providers })
  const run = await start(engine, "demo")
  await engine.idle(run)
  const state = engine.get(run)!
  assert.equal(state.status, "succeeded", JSON.stringify(state.nodes))
  const said = JSON.parse((state.nodes.work!.output as { text: string }).text)
  assert.equal(said.mode, 0o600)
  assert.match(said.out, /"serverInfo"/)
  assert.match(said.out, /over stdio/)
  assert.equal(said.out.trim().split("\n").length, 2)
  assert.equal(existsSync(said.file), false)
  assert.deepEqual(readdirSync(join(p.root, ".flows", "state", "gateway")), [])
})

test("openflow mcp by hand says what it is for", async () => {
  const env = { ...process.env, OPENFLOW_MCP_URL: "", OPENFLOW_MCP_TOKEN: "" }
  const out = await new Promise<string>((resolve) => execFile(process.execPath, [cli, "mcp"], { env }, (error, stdout, stderr) => resolve(`${error?.code} ${stdout}${stderr}`)))
  assert.match(out, /OpenFlow sets OPENFLOW_MCP_URL/)
  assert.doesNotMatch(out, /^0 /)
})

test("openflow run with no host keeps an attempt that asks alive, and openflow decide in another process answers it", { timeout: 90_000 }, async () => {
  const p = granted("")
  const script = join(p.base, "agent.cjs")
  writeFileSync(script, AGENT)
  p.write(".flows/flows/demo.yaml", "version: 1\nnodes:\n  work: { type: agent, provider: fake, prompt: go, connections: [{ name: notes, write: ask }] }\n")
  p.write(".flows/config.yaml", `version: 1
providers: { fake: { type: command, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(script)}, ${JSON.stringify(cli)}, --mcp-config, "{mcp_config}"], prompt: stdin, result: text, sandbox: false, env: { CALL: notes_add_note } } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(fileURLToPath(new URL("../connect/fake-stdio.ts", import.meta.url)))}] }
`)
  const env = { ...process.env, OPENFLOW_ROOT: "" }
  const running = spawn(process.execPath, [cli, "run", "demo"], { cwd: p.root, env, stdio: ["ignore", "pipe", "pipe"] })
  let out = ""
  for (const stream of [running.stdout, running.stderr]) stream.on("data", (d) => { out += d })
  const ended = new Promise<number | null>((resolve) => running.on("exit", resolve))
  try {
    await until(() => /openflow decide \S+ work allow/.test(out), 30_000)
    const [, run] = /openflow decide (\S+) work allow/.exec(out)!
    await new Promise((r) => setTimeout(r, 1000))
    assert.equal(running.exitCode, null, out)
    await new Promise<void>((resolve, reject) => execFile(process.execPath, [cli, "decide", run!, "work", "allow"], { cwd: p.root, env }, (e, stdout, stderr) => (e ? reject(new Error(stdout + stderr)) : resolve())))
    assert.equal(await ended, 0, out)
    assert.match(out, /work waits for a person[\s\S]*work decided: allow[\s\S]*succeeded/)
  } finally {
    running.kill()
  }
})
