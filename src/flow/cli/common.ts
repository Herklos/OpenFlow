// What every command shares: arguments, the project, output.
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { boardRoot } from "../../root.ts"
import { loadConfig } from "../def/index.ts"
import { readRun } from "../run/index.ts"
import type { FlowsConfig, RunState } from "../types.ts"

export type Context = { cwd: string; out: (line: string) => void; err: (line: string) => void }
export type Command = (context: Context, argv: string[]) => number | Promise<number>

export class CliError extends Error {}

export const QUEUED = "queued for the host (not applied yet): no host is running, start `openflow up` to apply it"

type Spec = Record<string, "string" | "boolean" | "list">

export function parse(argv: string[], spec: Spec, min: number, max: number, usage: string) {
  const options = Object.fromEntries(Object.entries(spec).map(([name, kind]) => [name, kind === "list" ? { type: "string" as const, multiple: true } : { type: kind }]))
  let parsed
  try { parsed = parseArgs({ args: argv, options, allowPositionals: true }) } catch (e) {
    throw new CliError(`${(e as Error).message}\nusage: openflow ${usage}`)
  }
  if (parsed.positionals.length < min || parsed.positionals.length > max) throw new CliError(`usage: openflow ${usage}`)
  const values = parsed.values as Record<string, unknown>
  return {
    args: parsed.positionals,
    text: (name: string) => values[name] as string | undefined,
    flag: (name: string) => values[name] === true,
    list: (name: string) => (values[name] as string[] | undefined) ?? [],
  }
}

export function pairs(list: string[], flag: string): Record<string, string> {
  return Object.fromEntries(list.map((item) => {
    const at = item.indexOf("=")
    if (at < 1) throw new CliError(`${flag} takes key=value, got ${item}`)
    return [item.slice(0, at), item.slice(at + 1)]
  }))
}

export function whole(text: string | undefined, flag: string): number | undefined {
  if (text === undefined) return
  if (!/^\d+$/.test(text)) throw new CliError(`${flag} takes a number, got ${text}`)
  return Number(text)
}

/** The nearest directory with .flows/. A linked git worktree belongs to its main checkout. */
export function projectRoot(cwd: string): string {
  const rooted = boardRoot(cwd)
  for (let dir = rooted; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".flows"))) return dir
    if (dirname(dir) === dir) throw new CliError(`no .flows/ in ${resolve(cwd)} or above: run openflow init`)
  }
}

export function projectConfig(root: string): FlowsConfig {
  const { config, problems } = loadConfig(root)
  const errors = problems.filter((p) => p.severity === "error")
  if (errors.length) throw new CliError(errors.map((p) => `.flows/config.yaml: ${p.path} ${p.message}`).join("\n"))
  return config
}

export function findRun(root: string, id: string): RunState {
  const run = /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) ? readRun(root, id) : undefined
  if (!run) throw new CliError(`no run ${id}`)
  return run
}

/** Text from agents, scripts and people goes to the terminal without control characters. */
export const clean = (text: string) => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "")

export const oneLine = (text: string, max = 200) => {
  const line = clean(text).replace(/\s+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 3)}...` : line
}

export function packageRoot(): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) return dir
    if (dirname(dir) === dir) throw new CliError("cannot find the openflow package")
  }
}

declare const OPENFLOW_VERSION: string | undefined
export const version = (): string => typeof OPENFLOW_VERSION === "string"
  ? OPENFLOW_VERSION
  : (JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8")) as { version: string }).version
