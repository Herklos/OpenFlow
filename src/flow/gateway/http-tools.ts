// `tools:` of an http connection: the requests an agent may make with it.
import { at, ID, knownKeys, Reader, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { HttpTool, HttpToolArgument, Json } from "../types.ts"

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const
const TYPES = ["string", "number", "integer", "boolean", "object", "array"] as const

function parseArguments(problems: Problems, path: string, raw: Record<string, Json>): Record<string, HttpToolArgument> {
  return Object.fromEntries(Object.entries(raw).flatMap(([name, value]) => {
    const where = at(path, name)
    if (!isObject(value)) return (problems.error(where, "must be a map such as {type: string, required: true}"), [])
    knownKeys(problems, where, value, ["type", "description", "required"])
    const reader = new Reader(problems, where, value)
    const description = reader.string("description")
    const required = reader.boolean("required")
    return [[name, { type: reader.oneOf("type", TYPES) ?? "string", ...(description === undefined ? {} : { description }), ...(required ? { required } : {}) }]]
  }))
}

export function parseHttpTools(problems: Problems, path: string, raw: Json | undefined): HttpTool[] | undefined {
  if (raw === undefined || raw === null) return
  if (!Array.isArray(raw)) return void problems.error(path, "must be a list of tools, each with name, method and path")
  const seen = new Set<string>()
  return raw.flatMap((value, i): HttpTool[] => {
    const where = at(path, i)
    if (!isObject(value)) return (problems.error(where, "must be a map with name, method and path"), [])
    knownKeys(problems, where, value, ["name", "description", "method", "path", "arguments", "effect"])
    const reader = new Reader(problems, where, value)
    const name = reader.string("name")
    const route = reader.string("path")
    const method = String(reader.get("method") ?? "GET").toUpperCase() as HttpTool["method"]
    const args = parseArguments(problems, at(where, "arguments"), reader.object("arguments") ?? {})
    if (name === undefined || !ID.test(name)) return (problems.error(at(where, "name"), "is required: use [a-z][a-z0-9_-]*"), [])
    if (seen.has(name)) problems.error(at(where, "name"), `there is already a tool "${name}"`)
    seen.add(name)
    if (!METHODS.includes(method)) problems.error(at(where, "method"), `must be one of ${METHODS.join(", ")}`)
    if (route === undefined || !route.startsWith("/") || route.startsWith("//")) return (problems.error(at(where, "path"), "is required and starts with one \"/\", such as /tickets/{id}"), [])
    for (const [, placeholder] of route.matchAll(/\{([^{}]*)\}/g)) {
      if (!args[placeholder!]) problems.error(at(where, "path"), `{${placeholder}} needs an argument of that name under \`arguments\``)
    }
    const description = reader.string("description")
    const effect = reader.oneOf("effect", ["read", "write"] as const)
    return [{ name, method, path: route, arguments: args, ...(description === undefined ? {} : { description }), ...(effect ? { effect } : {}) }]
  })
}
