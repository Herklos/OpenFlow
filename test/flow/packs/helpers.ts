// A temp project and a temp pack folder, with the CLI run as a real process.
import { execFile, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestContext } from "node:test"
import { MAIN } from "../cli/helpers.ts"

export const MANIFEST = `name: demo
version: "1.0.0"
title: Demo
description: A pack for tests.
field: tests
needs:
  models: [writer, critic]
`

export const flow = (text: string) => `version: 1
nodes:
  a: { type: set, values: { text: "${text}" } }
`

export function temp(t: TestContext, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "openflow-pack-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  for (const [path, text] of Object.entries(files)) write(path, text)
  const read = (path: string) => readFileSync(join(dir, path), "utf8")
  const has = (path: string) => existsSync(join(dir, path))
  return { dir, write, read, has }
}

export function project(t: TestContext) {
  const p = temp(t)
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: p.dir, encoding: "utf8", timeout: 120_000, input: "" })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  // Leaves the event loop free, so that tests beside each other run at once. The compiled modules are shared.
  const env = { ...process.env, NODE_COMPILE_CACHE: join(tmpdir(), "openflow-test-compile") }
  const start = (...args: string[]) => new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = execFile(process.execPath, [MAIN, ...args], { cwd: p.dir, env, encoding: "utf8", timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (_, out, err) => done({ code: child.exitCode, out, err }))
    child.stdin!.end()
  })
  return { ...p, cli, start, init: () => p.write(".flows/config.yaml", "version: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock }\nmodels:\n  writer: xai/grok-4.5\n") }
}

export const pack = (t: TestContext, files: Record<string, string> = {}) => temp(t, { "pack.yaml": MANIFEST, "flows/one.yaml": flow("one"), "flows/two.yaml": flow("two"), ...files })
