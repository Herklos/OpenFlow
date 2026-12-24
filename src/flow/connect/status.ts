// Each connection and whether it can be used, from the files alone: nothing is asked over the network.
import { createHash } from "node:crypto"
import { accessSync, constants, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import type { Connection, FlowsConfig } from "../types.ts"
import type { ConnectionItem } from "../web/contract.ts"
import { maskData } from "./mask.ts"
import { secretStates } from "./secrets.ts"
import { secretNames } from "./template.ts"

const KNOWN = ".flows/state/connections.json"
type Known = Record<string, { of: string; tools: string[] }>

/** Changes with the definition, so tools seen on another server are not shown. */
const mark = (connection: Connection) => createHash("sha256").update(JSON.stringify(connection)).digest("hex").slice(0, 16)

function known(root: string): Known {
  try { return JSON.parse(readFileSync(join(root, KNOWN), "utf8")) as Known } catch { return {} }
}

export function rememberTools(root: string, name: string, connection: Connection, tools: string[]): void {
  const file = join(root, KNOWN)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify(maskData({ ...known(root), [name]: { of: mark(connection), tools } })))
  renameSync(`${file}.tmp`, file)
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
    const tools = seen[name]?.of === mark(connection) ? seen[name]!.tools : undefined
    return {
      name, type: connection.type,
      title: connection.title ?? name,
      target: "command" in connection ? connection.command.join(" ") : "url" in connection ? connection.url : connection.base_url,
      state: missing.length || absent ? "missing" as const : "ok" as const,
      missing,
      ...(absent ? { note: `${connection.command[0]} is not on PATH` } : {}),
      ...(tools ? { tools } : {}),
    }
  }).map((item) => maskData(item))
}
