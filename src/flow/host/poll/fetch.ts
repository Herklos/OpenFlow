// One question to a connection. Only a reading tool or a GET: nobody is there to say yes to a write.
import { ConnectError } from "../../connect/error.ts"
import { maskData } from "../../connect/mask.ts"
import { connectMcp } from "../../connect/mcp/client.ts"
import { answerText, parseAnswer } from "../../connect/answer.ts"
import { open, readBody } from "../../connect/request.ts"
import { renderTemplate } from "../../def/index.ts"
import { prepare } from "../../run/exec/http.ts"
import { findTool, mcpConnection, toolOutput } from "../../run/exec/tool.ts"
import type { Scope } from "../../run/scope.ts"
import type { FlowsConfig, HttpNode, Json, PollTrigger } from "../../types.ts"

type Question = Pick<PollTrigger, "connection" | "tool" | "arguments" | "effect" | "get" | "query">

const TIMEOUT = 60_000

async function viaTool(root: string, config: FlowsConfig, trigger: Question, signal: AbortSignal, scope: Scope): Promise<Json> {
  const connection = mcpConnection(config, trigger.connection)
  const client = await connectMcp(connection, { root, config, signal, timeoutMs: connection.timeout_ms ?? TIMEOUT })
  try {
    const tool = findTool(await client.tools(), trigger.tool!, trigger.connection)
    if (!tool.readOnly && (tool.writes || trigger.effect !== "read")) {
      throw new ConnectError("may_write", tool.writes
        ? `the tool "${tool.name}" of "${trigger.connection}" says it writes, and this only reads: name a tool that reads`
        : `the tool "${tool.name}" of "${trigger.connection}" does not say that it only reads: check its documentation, and add \`effect: read\` if it does`, false)
    }
    const result = await client.call(tool, renderTemplate(trigger.arguments ?? {}, scope) as Record<string, Json>)
    const output = toolOutput(result)
    if (result.isError === true) throw new ConnectError("tool_failed", `"${tool.name}" failed: ${JSON.stringify(output).slice(0, 300)}`)
    return output
  } finally {
    await client.close()
  }
}

async function viaGet(root: string, config: FlowsConfig, trigger: Question, signal: AbortSignal, scope: Scope): Promise<Json> {
  const node = { method: "GET", url: trigger.get!, connection: trigger.connection, query: trigger.query ?? {}, headers: {} } as unknown as HttpNode
  const { url, headers, connection } = prepare({ root, config, node, scope })
  const opened = await open({ url, method: "GET", headers, signal, timeoutMs: connection?.timeout_ms ?? TIMEOUT, pinned: true })
  let bytes: Buffer
  try { bytes = await readBody(opened.response) } catch (e) { throw opened.fail(e) }
  opened.done()
  const { status } = opened.response
  if (status < 200 || status >= 300) throw new ConnectError("http_status", `GET ${url.origin}${url.pathname} answered ${status}`)
  try { return parseAnswer(answerText(bytes, opened.response.headers.get("content-type")) ?? "") } catch { throw new ConnectError("invalid_output", `GET ${url.origin}${url.pathname} did not answer with JSON`) }
}

export async function ask(root: string, config: FlowsConfig, trigger: Question, signal: AbortSignal, scope: Scope = {}): Promise<Json> {
  return maskData(trigger.tool === undefined ? await viaGet(root, config, trigger, signal, scope) : await viaTool(root, config, trigger, signal, scope))
}
