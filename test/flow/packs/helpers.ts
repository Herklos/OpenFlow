// A temp project and a temp pack folder, with the CLI run as a real process.
import { spawnSync } from "node:child_process"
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
  return { ...p, cli, init: () => p.write(".flows/config.yaml", "version: 1\ndefault_provider: mock\nproviders:\n  mock: { type: mock }\nmodels:\n  writer: xai/grok-4.5\n") }
}

export const pack = (t: TestContext, files: Record<string, string> = {}) => temp(t, { "pack.yaml": MANIFEST, "flows/one.yaml": flow("one"), "flows/two.yaml": flow("two"), ...files })
