// A temp project with the mock provider, and the CLI run as a real process.
import assert from "node:assert/strict"
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestContext } from "node:test"

export const MAIN = new URL("../../../src/flow/cli/main.ts", import.meta.url).pathname

export const CONFIG = `version: 1
default_provider: mock
providers:
  mock: { type: mock, script: mock.json }
`

export const ASK = `version: 1
inputs:
  who: { type: string, default: world }
nodes:
  hello:
    type: set
    values: { text: "hello {{ inputs.who }}" }
  ask:
    type: human
    prompt: "{{ nodes.hello.output.text }}?"
    fields: { count: { type: number } }
  done:
    type: set
    values: { count: "{{ nodes.ask.output.fields.count }}" }
edges:
  - hello -> ask -> done
outputs:
  count: nodes.done.output.count
`

export const SLOW = `version: 1
nodes:
  work: { type: agent, provider: mock, prompt: slow }
`

export function project(t: TestContext, files: Record<string, string>, mock: object[] = []) {
  const root = mkdtempSync(join(tmpdir(), "openflow-cli-"))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  write(".flows/config.yaml", CONFIG)
  write("mock.json", JSON.stringify(mock))
  for (const [name, text] of Object.entries(files)) write(`.flows/flows/${name}.yaml`, text)
  const children: ChildProcess[] = []
  t.after(async () => {
    for (const child of children) await stop(child, "SIGKILL")
    rmSync(root, { recursive: true, force: true })
  })

  const cli = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, ...env }, timeout: 30_000 })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }

  const start = (args: string[]) => {
    const child = spawn(process.execPath, [MAIN, ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    children.push(child)
    const output = { text: "" }
    child.stdout!.on("data", (chunk) => { output.text += chunk })
    child.stderr!.on("data", (chunk) => { output.text += chunk })
    return { child, output }
  }

  const up = async () => {
    const host = start(["up", "--no-web"])
    await until(() => host.output.text.includes("host running") || host.child.exitCode !== null)
    assert.equal(host.child.exitCode, null, host.output.text)
    return host
  }

  return { root, write, cli, start, up }
}

export async function until(what: () => unknown, ms = 15_000) {
  const end = Date.now() + ms
  while (!(await what())) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

export function stop(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM"): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(child.exitCode)
  return new Promise((resolve) => {
    child.once("exit", (code) => resolve(code))
    child.kill(signal)
  })
}
