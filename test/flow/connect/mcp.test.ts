import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { runsDir } from "../../../src/flow/run/journal.ts"
import { finished, project, send, start, until } from "../run/helpers.ts"
import { absent, everything, FAKE, mcpServer } from "./helpers.ts"

process.env.MCP_TEST_TOKEN = "mcp-tok+en/987654"
const TOKEN = process.env.MCP_TEST_TOKEN

const stdio = (name: string, mode: string, rest = "") => `  ${name}: { type: mcp, command: ["${process.execPath}", "${FAKE}", ${mode}${rest}], env: { TOKEN: "\${{ secret.key }}" } }\n`
const config = (connections: string) => `secrets: { key: { env: MCP_TEST_TOKEN } }\nconnections:\n${connections}`
const one = (connection: string, tool: string, rest = "") => `version: 1\nnodes:\n  a: { type: tool, connection: ${connection}, tool: ${tool}${rest} }\n`

const outcome = async (made: ReturnType<typeof project>, flow: string) => {
  const engine = await made.engine()
  const id = await start(engine, flow)
  return { id, run: await finished(engine, id) }
}

for (const mode of ["new", "old", "deaf"]) {
  test(`stdio, ${mode} server: arguments keep their types and the output is read`, async () => {
    const made = project({
      f: `version: 1
nodes:
  echo: { type: tool, connection: s, tool: echo, arguments: { text: "{{ inputs.t }}", n: "{{ inputs.n }}" } }
  parsed: { type: tool, connection: s, tool: one_text }
edges: [ echo -> parsed ]
inputs: { t: { type: string, default: hi }, n: { type: number, default: 3 } }
`,
      broken: one("s", "broken"), ask: one("s", "ask"), unknown: one("s", "ech"),
    }, config(stdio("s", mode).replace("command:", mode === "deaf" ? "timeout: 4s, command:" : "command:")))
    const { id, run } = await outcome(made, "f")
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(run.nodes.echo!.output, { args: { text: "hi", n: 3 } })
    assert.deepEqual(run.nodes.parsed!.output, { a: 1 })
    absent(everything(join(runsDir(made.root), id)), TOKEN)
    if (mode !== "new") return
    const broken = await outcome(made, "broken")
    assert.equal(broken.run.error!.code, "tool_failed")
    assert.match(broken.run.error!.message, /no such page \*\*\*/)
    absent(everything(join(runsDir(made.root), broken.id)), TOKEN)
    assert.match((await outcome(made, "ask")).run.error!.message, /which folder/)
    assert.match((await outcome(made, "unknown")).run.error!.message, /did you mean "echo"/)
  })
}

test("a server that dies, prints garbage, floods or never answers fails with a clear code", async () => {
  const modes = { die: "mcp_closed", garbage: "mcp_protocol", flood: "too_large", hang: "timeout" }
  const made = project(Object.fromEntries(Object.keys(modes).map((m) => [m, one(m, "echo", m === "hang" ? ", timeout: 1s" : "")])),
    config(`${Object.keys(modes).map((m) => stdio(m, m)).join("")}  none: { type: mcp, command: [no-such-program-here] }\n`))
  made.write(".flows/flows/none.yaml", one("none", "echo"))
  const engine = await made.engine()
  for (const [mode, code] of Object.entries({ ...modes, none: "mcp_spawn" })) {
    const id = await start(engine, mode)
    // The node's own timeout is kept by the engine's clock too.
    const run = await finished(engine, id)
    assert.equal(run.error!.code, code, `${mode}: ${run.error!.message}`)
    absent(everything(join(runsDir(made.root), id)), TOKEN)
  }
})

const alive = (pid: number) => {
  try { process.kill(pid, 0) } catch { return false }
  // A zombie nobody has reaped yet is not running.
  return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"))
}

test("cancelling kills the server and its children", { skip: process.platform !== "linux" }, async () => {
  const made = project({ f: one("s", "echo") }, "")
  const pids = join(made.base, "pids")
  made.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config(stdio("s", "tree", `, "${pids}"`))}`)
  const engine = await made.engine()
  const id = await start(engine, "f")
  await until(() => existsSync(pids) && readFileSync(pids, "utf8").includes(" "))
  const [parent, child] = readFileSync(pids, "utf8").split(" ").map(Number)
  await send(engine, { type: "cancel", run: id })
  await until(() => !alive(parent!) && !alive(child!))
})

test("a write tool that was sent is not sent again after a restart", async () => {
  const made = project({ f: one("s", "slow_write", ", on_interrupt: rerun, retry: { max: 2 }") }, "")
  const calls = join(made.base, "calls")
  made.write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config(stdio("s", "new", `, "${calls}"`))}`)
  const first = await made.engine()
  const id = await start(first, "f")
  await until(() => existsSync(calls))
  await first.close()
  const second = await made.engine()
  await second.idle(id)
  assert.equal(second.needs()[0]!.request.kind, "interrupted")
  assert.equal(readFileSync(calls, "utf8"), "slow_write\n")
  await send(second, { type: "cancel", run: id })
})

test("http: the new revision sends its headers, an old server gets the handshake, 401 does neither", async () => {
  const modern = await mcpServer("new")
  const sse = await mcpServer("sse")
  const old = await mcpServer("old")
  const denied = await mcpServer("denied")
  const connections = Object.entries({ modern, sse, old, denied }).map(([n, s]) => `  ${n}: { type: mcp, url: "${s.url}/mcp", headers: { authorization: "Bearer \${{ secret.key }}" } }\n`).join("")
  const args = `, arguments: { text: hi, region: "zürich" }`
  const made = project(Object.fromEntries(["modern", "sse", "old", "denied"].map((n) => [n, one(n, "echo", args)])), config(connections))
  for (const name of ["modern", "sse", "old"]) {
    const { run } = await outcome(made, name)
    assert.deepEqual(run.nodes.a!.output, { args: { text: "hi", region: "zürich" } }, `${name}: ${JSON.stringify(run.error)}`)
  }
  const call = modern.requests.at(-1)!
  assert.equal(call.headers["mcp-protocol-version"], "2026-07-28")
  assert.equal(call.headers["mcp-method"], "tools/call")
  assert.equal(call.headers["mcp-name"], "echo")
  assert.equal(call.headers["mcp-param-region"], `=?base64?${Buffer.from("zürich").toString("base64")}?=`)
  assert.equal(call.headers.authorization, `Bearer ${TOKEN}`)
  assert.equal(JSON.parse(call.body).params._meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28")
  assert.ok(!modern.requests.some((r) => r.body.includes('"initialize"')))
  assert.deepEqual(old.requests.map((r) => (r.body ? JSON.parse(r.body).method : r.method)), ["server/discover", "initialize", "notifications/initialized", "tools/list", "tools/call", "DELETE"])
  assert.equal((await outcome(made, "denied")).run.error!.code, "auth")
  assert.equal(denied.requests.length, 1)
})
