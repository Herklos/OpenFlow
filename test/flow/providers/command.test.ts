import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fillArgs } from "../../../src/flow/providers/command.ts"
import { createProviders } from "../../../src/flow/providers/index.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import type { AgentEvent, ProviderConfig } from "../../../src/flow/types.ts"
import { flows, never, request, tempRoot } from "./helpers.ts"

const CLI = `
const fs = require("node:fs")
const [mode, ...args] = process.argv.slice(2)
const stdin = fs.readFileSync(0, "utf8")
if (mode === "echo") process.stdout.write(JSON.stringify({ args, stdin, env: process.env.EXTRA ?? null }))
if (mode === "json") console.log('{"type":"init"}\\n' + JSON.stringify({ data: { answer: "done", sid: "s-9", cost: 0.25 } }))
if (mode === "quota") { console.error("Error: 429 usage limit reached for token " + process.env.EXTRA); process.exit(1) }
if (mode === "broken") { console.error("cannot compile"); process.exit(2) }
if (mode === "read") { try { console.log("read " + fs.readFileSync(args[0], "utf8")) } catch (e) { console.log("refused " + e.code) } }
if (mode === "write") { try { fs.writeFileSync(args[0], "x"); console.log("wrote") } catch (e) { console.log("refused " + e.code) } }
if (mode === "sleep") {
  const child = require("node:child_process").spawn("sleep", ["60"])
  fs.writeFileSync("pid", String(child.pid))
  setTimeout(() => {}, 60000)
}
`

function setup(t: TestContext, over: Partial<Extract<ProviderConfig, { type: "command" }>>, mode: string, args: string[] = []) {
  const root = tempRoot(t, { "cli.cjs": CLI })
  const config: ProviderConfig = { type: "command", command: [process.execPath, join(root, "cli.cjs"), mode, ...args], prompt: "stdin", result: "text", env: {}, sandbox: false, ...over }
  return { root, provider: createProviders(flows({ c: config }), { root }).get("c")! }
}

test("an argument without a value is dropped with its flag", () => {
  const args = ["cli", "--model", "{model}", "--cwd={cwd}", "--resume", "{session}", "-p", "{prompt}", "--x={session}", "end"]
  assert.deepEqual(fillArgs(args, { cwd: "/w", prompt: "a {model}" }), ["cli", "--cwd=/w", "-p", "a {model}", "end"])
})

test("placeholders, stdin, env and resume_args", async (t) => {
  const { root, provider } = setup(t, { env: { EXTRA: "from-config" }, resume_args: ["--resume", "{session}"], model: "m-1" }, "echo", ["--model", "{model}"])
  const first = JSON.parse((await provider.run(request(root), () => {}, never)).text)
  assert.deepEqual(first, { args: ["--model", "m-1"], stdin: "hello", env: "from-config" })
  const next = await provider.run(request(root, { session: "s-1", env: { EXTRA: "from-node" } }), () => {}, never)
  assert.deepEqual(JSON.parse(next.text), { args: ["--model", "m-1", "--resume", "s-1"], stdin: "hello", env: "from-node" })
  assert.equal(next.session, "s-1")
})

test("prompt as an argument, never through a shell", async (t) => {
  const { root, provider } = setup(t, { prompt: "arg" }, "echo")
  const out = JSON.parse((await provider.run(request(root, { prompt: "$(id) ; 'x'" }), () => {}, never)).text)
  assert.deepEqual(out.args, ["$(id) ; 'x'"])
  assert.equal(out.stdin, "")
})

test("JSON results read result, session and cost paths", async (t) => {
  const { root, provider } = setup(t, { result: "json", result_path: "data.answer", session_path: "data.sid", cost_path: "data.cost" }, "json")
  assert.deepEqual(await provider.run(request(root), () => {}, never), { text: "done", session: "s-9", usage: { cost_usd: 0.25 } })
})

test("failures are provider or agent errors, without env values", async (t) => {
  const quota = setup(t, { env: { EXTRA: "hunter2-secret" } }, "quota")
  await assert.rejects(quota.provider.run(request(quota.root), () => {}, never), (e: any) => {
    assert.equal(e.kind, "provider")
    assert.equal(e.code, "quota")
    assert.doesNotMatch(e.message, /hunter2/)
    return true
  })
  const broken = setup(t, {}, "broken")
  await assert.rejects(broken.provider.run(request(broken.root), () => {}, never), { kind: "agent", code: "command_failed" })
  const missing = setup(t, { command: ["/nonexistent/cli"] }, "echo")
  await assert.rejects(missing.provider.run(request(missing.root), () => {}, never), { kind: "provider", code: "spawn_failed" })
  assert.equal((await missing.provider.check!()).length, 1)
})

const alive = (pid: number) => {
  // A killed child of a killed parent can stay as a zombie in a container: that counts as dead.
  try { return !readFileSync(`/proc/${pid}/stat`, "utf8").includes(") Z ") } catch { try { process.kill(pid, 0); return true } catch { return false } }
}

test("abort kills the whole process group", async (t) => {
  const { root, provider } = setup(t, {}, "sleep")
  const stop = new AbortController()
  const events: AgentEvent[] = []
  const running = provider.run(request(root), (e) => events.push(e), stop.signal)
  while (!existsSync(join(root, "pid")) || !readFileSync(join(root, "pid"), "utf8")) await new Promise((r) => setTimeout(r, 20))
  stop.abort()
  await assert.rejects(running, { code: "cancelled" })
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(alive(Number(readFileSync(join(root, "pid"), "utf8"))), false)
})

const sandbox = sandboxStatus()
// bubblewrap mounts the path read-only; Seatbelt refuses the call itself.
const refusedWrite = process.platform === "darwin" ? "refused EPERM" : "refused EROFS"

test("sandboxed commands cannot write .flows/ and keep their env", { skip: sandbox !== "on" }, async (t) => {
  const { root, provider } = setup(t, { sandbox: true }, "write", ["{cwd}/.flows/x"])
  assert.equal((await provider.run(request(root), () => {}, never)).text, refusedWrite)
  assert.equal(existsSync(join(root, ".flows", "x")), false)
  const echo = setup(t, { sandbox: true, env: { EXTRA: "kept" } }, "echo")
  assert.equal(JSON.parse((await echo.provider.run(request(echo.root), () => {}, never)).text).env, "kept")
})

test("a read-only request mounts the working directory read-only", { skip: sandbox !== "on" }, async (t) => {
  const { root, provider } = setup(t, { sandbox: true }, "write", ["{cwd}/x"])
  assert.equal((await provider.run(request(root, { readonly: true }), () => {}, never)).text, refusedWrite)
  assert.equal(existsSync(join(root, "x")), false)
})

test("sandboxed commands cannot read the secrets file", { skip: sandbox !== "on" }, async (t) => {
  const { root, provider } = setup(t, { sandbox: true }, "read", ["{cwd}/.flows/secrets.env"])
  mkdirSync(join(root, ".flows"), { recursive: true })
  writeFileSync(join(root, ".flows", "secrets.env"), "KEY=super-secret-value\n")
  assert.doesNotMatch((await provider.run(request(root), () => {}, never)).text, /super-secret/)
})
