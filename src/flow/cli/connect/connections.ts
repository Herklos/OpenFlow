// `connections`, `connections test`, `connections tools`.
import { mask, maskData } from "../../connect/mask.ts"
import type { Tool } from "../../connect/mcp/client.ts"
import { askTools, reach } from "../../connect/reach.ts"
import { SECRETS_FILE, secretStates } from "../../connect/secrets.ts"
import { connectionList } from "../../connect/status.ts"
import { didYouMean } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { Connection, FlowsConfig, Json } from "../../types.ts"
import type { ConnectionItem } from "../../web/contract.ts"
import { clean, CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command, type Context } from "../common.ts"

export function pickConnection(config: FlowsConfig, name: string): Connection {
  const all = config.connections ?? {}
  if (Object.hasOwn(all, name)) return all[name]!
  throw new CliError(`no connection ${name}${didYouMean(name, Object.keys(all))}: openflow connections lists them`)
}

/** Runs `work` with a signal that Ctrl-C aborts, so no server process is left behind. */
export async function interruptible<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  try {
    return await work(controller.signal)
  } finally {
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
  }
}

export async function listTools(root: string, config: FlowsConfig, name: string): Promise<{ revision: string; tools: Tool[] }> {
  const connection = pickConnection(config, name)
  if (connection.type !== "mcp") throw new CliError(`"${name}" is an http connection: it has no tools, use it in an http node`)
  return interruptible((signal) => askTools(root, config, name, connection, signal))
}

const missingLines = (item: ConnectionItem) => (item.missing.length ? item.missing.map((m) => `secret "${m.secret}" ${m.problem}`) : item.note ? [item.note] : [])

function list(context: Context, root: string, config: FlowsConfig, json: boolean): number {
  const items = connectionList(root, config)
  const used = new Set(items.flatMap((i) => i.missing.map((m) => m.secret)))
  // Secrets of no connection, such as a webhook's, are reported too.
  const others = secretStates(root, config).flatMap((s) => (used.has(s.name) || !("problem" in s) ? [] : [`secret "${s.name}" ${s.problem}`]))
  if (json) {
    context.out(JSON.stringify({ connections: items, problems: others }, null, 2))
    return 0
  }
  if (!items.length) context.out("no connections: add `connections:` to .flows/config.yaml")
  const wide = Math.max(0, ...items.map((i) => i.name.length))
  for (const item of items) {
    context.out(`${item.name.padEnd(wide)}  ${item.type.padEnd(4)}  ${item.state.padEnd(9)}  ${oneLine(item.target, 80)}`)
    for (const line of missingLines(item)) context.out(`${" ".repeat(wide)}  ${line}`)
  }
  for (const line of others) context.out(line)
  if (items.some((i) => i.missing.length) || others.length) context.out(`\nA value goes in the environment or in ${SECRETS_FILE} as NAME=value (then chmod 600 ${SECRETS_FILE}).`)
  else if (items.length) context.out("\nopenflow connections test  reaches each one")
  return 0
}

async function test(context: Context, root: string, config: FlowsConfig, name?: string): Promise<number> {
  const names = name === undefined ? Object.keys(config.connections ?? {}) : [name]
  if (!names.length) throw new CliError("no connections: add `connections:` to .flows/config.yaml")
  let failed = false
  for (const one of names) {
    const connection = pickConnection(config, one)
    try {
      context.out(`ok    ${one}: ${await interruptible((signal) => reach(root, config, one, connection, signal))}`)
    } catch (e) {
      failed = true
      context.out(`fail  ${one}: ${oneLine(mask((e as Error).message), 500)}`)
    }
  }
  return failed ? 1 : 0
}

function argumentLines(schema: Json | undefined): string[] {
  if (!isObject(schema) || !isObject(schema.properties)) return []
  const required = Array.isArray(schema.required) ? schema.required : []
  return Object.entries(schema.properties).map(([name, value]) => {
    const spec = isObject(value) ? value : {}
    const kind = Array.isArray(spec.enum) ? spec.enum.join("|") : String(spec.type ?? "any")
    const about = typeof spec.description === "string" ? `  ${oneLine(spec.description, 100)}` : ""
    return `    ${clean(name)}: ${clean(kind)}${required.includes(name) ? " (required)" : ""}${about}`
  })
}

async function tools(context: Context, root: string, config: FlowsConfig, name: string, json: boolean): Promise<number> {
  const found = maskData((await listTools(root, config, name)).tools)
  if (json) {
    context.out(JSON.stringify({ tools: found }, null, 2))
    return 0
  }
  if (!found.length) context.out(`${name} has no tools`)
  for (const tool of found) {
    context.out(`${oneLine(tool.name)}  [${tool.readOnly ? "read" : "write"}]${tool.description ? `  ${oneLine(tool.description, 120)}` : ""}`)
    for (const line of argumentLines(tool.inputSchema)) context.out(line)
  }
  if (found.length) context.out(`\nTry one that reads: openflow call ${name} <tool> [name=value ...]`)
  return 0
}

export const connections: Command = async (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 2, USAGE.connections)
  const [action, name] = args.args
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  if (action === undefined) return list(context, root, config, args.flag("json"))
  if (action === "test") return test(context, root, config, name)
  if (action === "tools" && name !== undefined) return tools(context, root, config, name, args.flag("json"))
  throw new CliError(`usage: openflow ${USAGE.connections}`)
}
