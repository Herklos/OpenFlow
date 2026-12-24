// A temp project with its hosts, for triggers and notifications.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestContext } from "node:test"
import { startHost, type Host } from "../../../src/flow/host/index.ts"
import { listRuns } from "../../../src/flow/run/index.ts"

export const CONFIG = "version: 1\nproviders: { m: { type: mock } }\n"

export function project(t: TestContext, flows: Record<string, string>, config = CONFIG) {
  const base = mkdtempSync(join(tmpdir(), "openflow-watch-"))
  const root = join(base, "repo")
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  write(".flows/config.yaml", config)
  for (const [name, text] of Object.entries(flows)) write(`.flows/flows/${name}.yaml`, text)
  const closers: (() => Promise<void>)[] = []
  t.after(async () => {
    for (const close of closers) await close()
    rmSync(base, { recursive: true, force: true })
  })
  const logs: string[] = []
  const host = async (options: { schedule?: boolean; notifyRetryMs?: number } = {}): Promise<Host> => {
    const h = await startHost({ root, log: (line) => logs.push(line), ...options })
    closers.push(h.close)
    return h
  }
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  const runs = (flow: string) => listRuns(root).filter((r) => r.flow === flow).reverse()
  return { root, write, host, logs, git, runs }
}

export async function run(host: Host, flow: string, inputs: Record<string, string> = {}) {
  const result = await host.engine.apply({ type: "start", flow, inputs })
  assert.ok(result.ok, JSON.stringify(result))
  await host.engine.idle(result.run)
  return host.engine.get(result.run!)!
}

export async function until(what: () => unknown, ms = 10_000) {
  const end = Date.now() + ms
  while (!what()) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** Longer than one pass of the host. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 1300))
