// The `connections` and `secrets` of .flows/config.yaml.
import { at, duration, ID, knownKeys, type Problems, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { references } from "../def/expr-parse.ts"
import { segments } from "../def/template.ts"
import type { Connection, FlowsConfig, Json } from "../types.ts"
import { parseHttpTools } from "../gateway/http-tools.ts"

export function parseSecrets(problems: Problems, raw: Json | undefined): FlowsConfig["secrets"] {
  if (raw === undefined || raw === null) return
  if (!isObject(raw)) return void problems.error("secrets", "must be a map such as {name: {env: VARIABLE}}")
  return Object.fromEntries(Object.entries(raw).flatMap(([name, value]) => {
    const path = `secrets.${name}`
    if (!ID.test(name)) return (problems.error(path, `invalid name "${name}": use [a-z][a-z0-9_-]*`), [])
    if (!isObject(value)) return (problems.error(path, "must be a map such as {env: VARIABLE}"), [])
    knownKeys(problems, path, value, ["env"])
    if (typeof value.env !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.env)) return (problems.error(at(path, "env"), "must be the name of an environment variable"), [])
    return [[name, { env: value.env }]]
  }))
}

/** Text that may hold `${{ secret.name }}` and nothing else in braces. */
function secretTemplates(problems: Problems, path: string, values: Record<string, string>, secrets: FlowsConfig["secrets"]) {
  for (const [key, value] of Object.entries(values)) {
    try {
      for (const part of segments(value)) {
        if (!("expr" in part)) continue
        const [ref, ...more] = references(part.expr)
        const name = ref?.startsWith("secret.") ? ref.slice("secret.".length) : undefined
        if (name === undefined || more.length || part.expr !== ref) problems.error(at(path, key), "a connection can only read secrets, written as ${{ secret.name }}")
        else if (!secrets || !Object.hasOwn(secrets, name)) problems.error(at(path, key), `unknown secret "${name}": declare it under \`secrets:\``)
      }
    } catch (e) {
      problems.error(at(path, key), (e as Error).message)
    }
  }
}

function address(problems: Problems, path: string, value: string | undefined): string | undefined {
  if (value === undefined) return
  let url: URL | undefined
  try { url = new URL(value) } catch { /* reported below */ }
  if (!url || !/^https?:$/.test(url.protocol) || value.includes("{{")) return void problems.error(path, "must be an http or https address")
  if (url.username || url.password || url.search || url.hash) return void problems.error(path, "must not hold a user, password, query or fragment: send credentials in `headers`")
  return value
}

function connection(problems: Problems, path: string, value: Json, secrets: FlowsConfig["secrets"]): Connection | undefined {
  if (!isObject(value)) return void problems.error(path, "must be a map")
  const reader = new Reader(problems, path, value)
  const type = reader.oneOf("type", ["http", "mcp"] as const)
  if (!type) {
    if (reader.get("type") === undefined) problems.error(at(path, "type"), "is required: http or mcp")
    return
  }
  const stdio = type === "mcp" && reader.get("command") !== undefined
  const keys = type === "http" ? ["base_url", "headers", "tools"] : stdio ? ["command", "env", "sandbox"] : ["url", "headers"]
  knownKeys(problems, path, value, ["type", "title", "timeout", "timeout_ms", ...keys])
  const title = reader.string("title")
  const timeout = duration(reader, "timeout")
  const common = { ...(title === undefined ? {} : { title }), ...(timeout ? { timeout_ms: timeout } : {}) }
  const map = (key: "headers" | "env") => {
    const out = reader.env(key)
    secretTemplates(problems, at(path, key), out, secrets)
    return out
  }
  if (stdio) {
    const command = reader.strings("command")
    if (!command?.[0]) return void problems.error(at(path, "command"), "must be a non-empty list of strings")
    return { ...common, type: "mcp", command, env: map("env"), sandbox: reader.boolean("sandbox") ?? false }
  }
  const key = type === "http" ? "base_url" : "url"
  if (reader.get(key) === undefined) return void problems.error(at(path, key), type === "http" ? "is required" : "an mcp connection needs `url` or `command`")
  const url = address(problems, at(path, key), reader.string(key))
  const headers = map("headers")
  if (url === undefined) return
  if (type === "mcp") return { ...common, type, url, headers }
  const tools = parseHttpTools(problems, at(path, "tools"), reader.get("tools"))
  return { ...common, type, base_url: url, headers, ...(tools ? { tools } : {}) }
}

export function parseConnections(problems: Problems, raw: Json | undefined, secrets: FlowsConfig["secrets"]): FlowsConfig["connections"] {
  if (raw === undefined || raw === null) return
  if (!isObject(raw)) return void problems.error("connections", "must be a map of names to connections")
  return Object.fromEntries(Object.entries(raw).flatMap(([name, value]) => {
    const path = `connections.${name}`
    if (!ID.test(name)) return (problems.error(path, `invalid name "${name}": use [a-z][a-z0-9_-]*`), [])
    const parsed = connection(problems, path, value, secrets)
    return parsed ? [[name, parsed]] : []
  }))
}
