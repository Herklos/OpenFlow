import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { createProviders } from "../../../src/flow/providers/index.ts"
import { start } from "../run/helpers.ts"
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
  { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "notes_echo", arguments: { text: "over stdio" } } },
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
