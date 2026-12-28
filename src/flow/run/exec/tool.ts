// `tool` nodes: one call of one tool of an MCP server, with a server or a session of its own.
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { ConnectError } from "../../connect/error.ts"
import { byteMask, maskData } from "../../connect/mask.ts"
import { connectMcp, type McpConnection, type Tool } from "../../connect/mcp/client.ts"
import { didYouMean } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import { renderTemplate, validateOutput } from "../../def/index.ts"
import type { FlowsConfig, Json, ToolNode } from "../../types.ts"
import { nodeDir } from "../journal.ts"
import { failure, logger, type ConnectJob } from "./http.ts"
import { fail, messageOf, type Outcome } from "./outcome.ts"

export const TOOL_TIMEOUT = 5 * 60_000
const MAX_STDERR = 1024 * 1024

export function mcpConnection(config: FlowsConfig, name: string): McpConnection {
  const found = config.connections?.[name]
  if (found?.type !== "mcp") throw new ConnectError("unknown_connection", `there is no mcp connection "${name}" in .flows/config.yaml`, false)
  return found
}

export const toolArguments = (node: ToolNode, scope: Record<string, unknown>) => renderTemplate(node.arguments, scope) as Record<string, Json>

export function findTool(tools: Tool[], name: string, connection: string): Tool {
  const found = tools.find((t) => t.name === name)
  if (found) return found
  throw new ConnectError("unknown_tool", `"${connection}" has no tool "${name}"${didYouMean(name, tools.map((t) => t.name))}: see openflow connections tools ${connection}`, false)
}

/** `structuredContent`, else the JSON of a single text item, else the text. */
export function toolOutput(result: Record<string, Json>): Json {
  if (result.structuredContent !== undefined) return result.structuredContent
  const content = Array.isArray(result.content) ? result.content : []
  const texts = content.flatMap((c) => (isObject(c) && c.type === "text" && typeof c.text === "string" ? [c.text] : []))
  if (content.length === 1 && texts.length === 1) {
    try { return JSON.parse(texts[0]!) as Json } catch { /* plain text */ }
  }
  return { text: texts.join("\n") }
}

export async function runTool(job: ConnectJob<ToolNode> & { killGraceMs: number }, signal: AbortSignal): Promise<Outcome> {
  const { node } = job
  let write = node.effect !== "read"
  let sent = false
  const log = logger(job)
  const file = join(nodeDir(job.root, job.run, node.id, job.visit, job.index), "log.txt")
  const stream = byteMask()
  let logged = 0
  let torn = false
  const append = (chunk: Buffer) => {
    if (chunk.length) torn = chunk.at(-1) !== 10
    if (logged < MAX_STDERR) appendFileSync(file, chunk.subarray(0, MAX_STDERR - logged))
    logged += chunk.length
  }
  try {
    const connection = mcpConnection(job.config, node.connection)
    const args = toolArguments(node, job.scope)
    const held = () => {
      log(`tool ${node.tool} on ${node.connection}: not called, this is a dry run`)
      return job.withhold!({ what: `${node.tool} on ${node.connection}`, body: maskData(args) })
    }
    if (job.withhold && node.effect === "write") return held()
    log(`tool ${node.tool} on ${node.connection}`)
    const client = await connectMcp(connection, {
      root: job.root, config: job.config, signal, timeoutMs: node.timeout_ms ?? connection.timeout_ms ?? TOOL_TIMEOUT,
      graceMs: job.killGraceMs, stderr: (chunk) => append(stream.push(chunk)),
    })
    let result: Record<string, Json>
    try {
      // The list says whether the tool only reads, and which arguments an HTTP server wants as headers.
      const tool = node.effect === undefined || "url" in connection ? findTool(await client.tools(), node.tool, node.connection) : node.tool
      if (node.effect === undefined && typeof tool !== "string") write = !tool.readOnly
      if (write && job.withhold) return held()
      result = await client.call(tool, args, write ? () => { job.sending(); sent = true } : undefined)
    } finally {
      await client.close()
      append(stream.flush())
      // What the server left half written does not run into the next line.
      if (torn) append(Buffer.from("\n"))
    }
    const output = maskData(toolOutput(result))
    if (result.isError === true) {
      const said = isObject(output) && typeof output.text === "string" ? output.text : JSON.stringify(output)
      log(`failed: ${said.slice(0, 2000)}`)
      // The server said no: whether a write happened is unknown, so it is not repeated.
      return { ...fail("tool_failed", said.slice(0, 500) || "the tool failed", !write), output }
    }
    log("done")
    const problems = node.output ? validateOutput(node.output, output) : []
    if (problems.length) return { ...fail("invalid_output", problems.join("; "), !write), output }
    return { status: "succeeded", output }
  } catch (e) {
    log(messageOf(e))
    return failure(e, write, sent)
  }
}
