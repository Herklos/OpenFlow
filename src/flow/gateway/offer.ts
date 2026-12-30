// What the grants of a node come to: the tools the agent is shown, and how each is called.
import { ConnectError } from "../connect/error.ts"
import { connectMcp, type McpConnection, type Tool } from "../connect/mcp/client.ts"
import { answerText, parseAnswer } from "../connect/answer.ts"
import { open, place, readBody } from "../connect/request.ts"
import { askTools } from "../connect/reach.ts"
import { secretStates } from "../connect/secrets.ts"
import { addQuery, buildUrl, renderSecret } from "../connect/template.ts"
import { isObject } from "../def/expr-eval.ts"
import { toolOutput } from "../run/exec/tool.ts"
import type { Connection, ConnectionGrant, FlowsConfig, HttpTool, Json } from "../types.ts"
import { matches, toolName } from "./names.ts"

const TIMEOUT = 60_000

export type Answer = { output: Json; failed: boolean }
export type Offered = {
  name: string
  connection: string
  tool: string
  description: string
  input: Record<string, Json>
  write: boolean
  policy: ConnectionGrant["write"]
  /** `sending` runs when the request is about to leave. */
  call(args: Record<string, Json>, signal: AbortSignal, sending?: () => void): Promise<Answer>
}

type Found = Pick<Offered, "tool" | "description" | "input" | "write" | "call">

function mcpTool(root: string, config: FlowsConfig, connection: McpConnection, tool: Tool): Found {
  const schema = isObject(tool.inputSchema) ? tool.inputSchema : {}
  return {
    tool: tool.name, description: tool.description ?? "", write: !tool.readOnly,
    input: { ...schema, type: "object" },
    async call(args, signal, sending) {
      const client = await connectMcp(connection, { root, config, signal, timeoutMs: connection.timeout_ms ?? 5 * TIMEOUT })
      try {
        // An HTTP server may want some arguments as headers, which its schema says.
        const result = await client.call(tool, args, sending)
        return { output: toolOutput(result), failed: result.isError === true }
      } finally {
        await client.close()
      }
    },
  }
}

function httpTool(root: string, config: FlowsConfig, connection: Connection & { type: "http" }, tool: HttpTool): Found {
  const read = tool.method === "GET" || tool.method === "HEAD"
  const specs = Object.entries(tool.arguments)
  const required = specs.filter(([, s]) => s.required).map(([name]) => name)
  return {
    tool: tool.name,
    description: tool.description ?? `${tool.method} ${tool.path}`,
    write: tool.effect ? tool.effect === "write" : !read,
    input: {
      type: "object", additionalProperties: false, ...(required.length ? { required } : {}),
      properties: Object.fromEntries(specs.map(([name, s]) => [name, { type: s.type, ...(s.description ? { description: s.description } : {}) }])),
    },
    async call(args, signal, sending) {
      const unknown = Object.keys(args).find((name) => !Object.hasOwn(tool.arguments, name))
      if (unknown !== undefined) throw new ConnectError("bad_arguments", `there is no argument "${unknown}"`, false)
      const missing = required.find((name) => args[name] === undefined || args[name] === null || args[name] === "")
      if (missing) throw new ConnectError("bad_arguments", `the argument "${missing}" is required`, false)
      const rest = { ...args }
      const path = tool.path.replace(/\{([^{}]*)\}/g, (_, name: string) => {
        const value = rest[name]
        delete rest[name]
        if (value === undefined || value === null || value === "") throw new ConnectError("bad_arguments", `the argument "${name}" is required`, false)
        return encodeURIComponent(typeof value === "object" ? JSON.stringify(value) : String(value))
      })
      const url = buildUrl(path, connection.base_url)
      const states = secretStates(root, config)
      const headers = Object.fromEntries(Object.entries(connection.headers).map(([key, value]) => [key.toLowerCase(), String(renderSecret(value, {}, states))]))
      const inBody = !read && tool.method !== "DELETE"
      if (!inBody) addQuery(url, rest)
      else headers["content-type"] ||= "application/json"
      sending?.()
      const opened = await open({ url, method: tool.method, headers, body: inBody ? JSON.stringify(rest) : undefined, signal, timeoutMs: connection.timeout_ms ?? TIMEOUT, pinned: true })
      const { status } = opened.response
      let bytes: Buffer
      try { bytes = await readBody(opened.response) } catch (e) { throw opened.fail(e) }
      opened.done()
      const type = opened.response.headers.get("content-type")
      const text = answerText(bytes, type) ?? `(${bytes.length} bytes of ${type ?? "a file"}, which is no text)`
      let body: Json = text
      try { body = parseAnswer(text) } catch { /* text */ }
      const failed = status < 200 || status >= 300
      return { output: failed ? { error: `${tool.method} ${place(url)} answered ${status}`, body } : body, failed }
    },
  }
}

async function found(root: string, config: FlowsConfig, name: string, signal: AbortSignal): Promise<Found[]> {
  const connection = config.connections?.[name]
  if (!connection) throw new ConnectError("unknown_connection", `there is no connection "${name}" in .flows/config.yaml`, false)
  if (connection.type === "http") return (connection.tools ?? []).map((tool) => httpTool(root, config, connection, tool))
  const { tools } = await askTools(root, config, name, connection, signal)
  return tools.map((tool) => mcpTool(root, config, connection, tool))
}

/** Writes under `write: refuse` are not listed; they come back apart, so that a call of one can be answered. */
export async function offer(root: string, config: FlowsConfig, grants: ConnectionGrant[], signal: AbortSignal): Promise<{ tools: Offered[]; withheld: Offered[] }> {
  const taken = new Set<string>()
  const tools: Offered[] = []
  const withheld: Offered[] = []
  for (const grant of grants) {
    const all = await found(root, config, grant.name, signal)
    const missing = grant.tools?.find((pattern) => !pattern.includes("*") && !all.some((t) => t.tool === pattern))
    if (missing !== undefined) throw new ConnectError("unknown_tool", `"${grant.name}" has no tool "${missing}": see openflow connections tools ${grant.name}`, false)
    for (const tool of all) {
      if (grant.tools && !grant.tools.some((pattern) => matches(pattern, tool.tool))) continue
      const name = toolName(grant.name, tool.tool, taken)
      taken.add(name)
      const one = { ...tool, name, connection: grant.name, policy: grant.write }
      ;(tool.write && grant.write === "refuse" ? withheld : tools).push(one)
    }
  }
  return { tools, withheld }
}
