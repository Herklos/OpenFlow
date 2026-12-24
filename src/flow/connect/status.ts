// Each connection and whether it can be used, from the files alone: nothing is asked over the network.
import { createHash } from "node:crypto"
import { accessSync, constants, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import type { Connection, FlowsConfig } from "../types.ts"
import type { ConnectionItem, ConnectionTool } from "../web/contract.ts"
import { isObject } from "../def/expr-eval.ts"
import { maskData } from "./mask.ts"
import type { Tool } from "./mcp/client.ts"
import { secretStates } from "./secrets.ts"
import { secretNames } from "./template.ts"

const KNOWN = ".flows/state/connections.json"
/** What the last try of each connection gave. */
type Seen = { of: string; at?: string; tools?: ConnectionTool[]; error?: string }
type Known = Record<string, Seen>

/** Changes with the definition, so tools seen on another server are not shown. */
const mark = (connection: Connection) => createHash("sha256").update(JSON.stringify(connection)).digest("hex").slice(0, 16)

function known(root: string): Known {
  try { return JSON.parse(readFileSync(join(root, KNOWN), "utf8")) as Known } catch { return {} }
}

export function remember(root: string, name: string, connection: Connection, seen: { tools?: ConnectionTool[]; error?: string }): void {
  const file = join(root, KNOWN)
  mkdirSync(join(file, ".."), { recursive: true })
  const entry: Seen = { of: mark(connection), at: new Date().toISOString(), ...seen }
  writeFileSync(`${file}.tmp`, JSON.stringify(maskData({ ...known(root), [name]: entry })))
  renameSync(`${file}.tmp`, file)
}

export function toolItem(tool: Tool): ConnectionTool {
  const schema = isObject(tool.inputSchema) ? tool.inputSchema : {}
  const required = Array.isArray(schema.required) ? schema.required : []
  return {
    name: tool.name, ...(tool.description ? { description: tool.description } : {}), effect: tool.readOnly ? "read" : "write",
    arguments: Object.entries(isObject(schema.properties) ? schema.properties : {}).map(([name, value]) => {
      const spec = isObject(value) ? value : {}
      return { name, ...(typeof spec.type === "string" ? { type: spec.type } : {}), required: required.includes(name), ...(typeof spec.description === "string" ? { description: spec.description } : {}) }
    }),
  }
}

function onPath(root: string, command: string): boolean {
  const candidates = command.includes("/") ? [resolve(root, command)] : (process.env.PATH ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, command))
  return candidates.some((path) => {
    try {
      accessSync(path, constants.X_OK)
      return statSync(path).isFile()
    } catch { return false }
  })
}

export function connectionList(root: string, config: FlowsConfig): ConnectionItem[] {
  const states = secretStates(root, config)
  const seen = known(root)
  return Object.entries(config.connections ?? {}).map(([name, connection]) => {
    const values = "command" in connection ? connection.env : connection.headers
    const needed = new Set(secretNames(values))
    const missing = states.flatMap((s) => (needed.has(s.name) && "problem" in s ? [{ secret: s.name, env: s.env, problem: s.problem }] : []))
    const absent = "command" in connection && !onPath(root, connection.command[0]!)
    const last = seen[name]?.of === mark(connection) && Object.hasOwn(seen[name]!, "at") ? seen[name]! : undefined
    const missed = missing.length > 0 || absent
    const note = absent ? `${connection.command[0]} is not on PATH` : missing.length ? missing.map((m) => `secret "${m.secret}" ${m.problem}`).join("; ") : last?.error
    return {
      name, type: connection.type,
      title: connection.title ?? name,
      target: "command" in connection ? connection.command.join(" ") : "url" in connection ? connection.url : connection.base_url,
      state: missed ? "missing" as const : last?.error ? "failed" as const : last ? "ok" as const : "unchecked" as const,
      missing,
      secrets: states.filter((s) => needed.has(s.name)).map((s) => ({ name: s.name, env: s.env, set: "value" in s })),
      ...(note ? { note } : {}),
      ...(last?.at ? { checked_at: last.at } : {}),
      ...(last?.tools ? { tools: last.tools } : {}),
    }
  }).map((item) => maskData(item))
}
