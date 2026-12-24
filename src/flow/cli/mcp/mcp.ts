// `openflow mcp`: the gateway of the current attempt over stdio, for a client that only starts commands.
import { createInterface } from "node:readline"
import { isObject } from "../../def/expr-eval.ts"
import { CliError, parse, USAGE, type Command } from "../common.ts"

export const mcp: Command = async (context, argv) => {
  parse(argv, {}, 0, 0, USAGE.mcp)
  const { OPENFLOW_MCP_URL: url, OPENFLOW_MCP_TOKEN: token } = process.env
  if (!url || !token) throw new CliError("openflow mcp passes on the tools of a running step: OpenFlow sets OPENFLOW_MCP_URL and OPENFLOW_MCP_TOKEN for a command provider whose node has `connections:`. Run by hand, it has none to pass on")
  const open = new Set<Promise<void>>()
  const forward = async (line: string) => {
    let message: unknown
    try { message = JSON.parse(line) } catch { return context.out(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } })) }
    const id = isObject(message) ? message.id : undefined
    try {
      const response = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: line })
      const text = await response.text()
      if (id === undefined) return
      const data = text.startsWith("{") ? text : text.split("\n").findLast((l) => l.startsWith("data: "))?.slice(6)
      if (!response.ok || !data) throw new Error(`the gateway answered ${response.status}`)
      context.out(data)
    } catch (e) {
      if (id !== undefined) context.out(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message: `${(e as Error).message}: the attempt these tools belong to may be over` } }))
    }
  }
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue
    const work = forward(line).finally(() => open.delete(work))
    open.add(work)
  }
  await Promise.all(open)
  return 0
}
