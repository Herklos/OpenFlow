// One MCP server over streamable HTTP, on loopback, for one attempt.
import { createHash, timingSafeEqual } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { isObject } from "../def/expr-eval.ts"
import type { Json } from "../types.ts"

const MAX_REQUEST = 1024 * 1024
const KEEPALIVE_MS = 10_000
const PROTOCOL = "2025-11-25"

export type ToolInfo = { name: string; description: string; inputSchema: Record<string, Json> }
export type Handler = {
  list(): ToolInfo[]
  call(name: string, args: Record<string, Json>, gone: AbortSignal): Promise<{ text: string; failed: boolean }>
}

const digest = (text: string) => createHash("sha256").update(text).digest()

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_REQUEST) throw new Error("too large")
    parts.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"))
}

const send = (res: ServerResponse, status: number, value?: unknown) => {
  res.writeHead(status, value === undefined ? {} : { "content-type": "application/json" })
  res.end(value === undefined ? undefined : JSON.stringify(value))
}

/** A call can wait for a person: the headers go at once and comments keep the line open. */
async function stream(res: ServerResponse, work: (gone: AbortSignal) => Promise<unknown>) {
  const gone = new AbortController()
  res.on("close", () => { if (!res.writableFinished) gone.abort() })
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
  res.write(": open\n\n")
  const beat = setInterval(() => res.write(": waiting\n\n"), KEEPALIVE_MS)
  try {
    const message = await work(gone.signal)
    res.end(`event: message\ndata: ${JSON.stringify(message)}\n\n`)
  } finally {
    clearInterval(beat)
  }
}

async function answer(req: IncomingMessage, res: ServerResponse, handler: Handler) {
  if (req.method === "DELETE") return send(res, 200)
  if (req.method !== "POST") return send(res, 405)
  const message = await body(req).catch(() => undefined)
  if (!isObject(message) || typeof message.method !== "string") return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "not a JSON-RPC request" } })
  const { id, method } = message
  if (id === undefined) return send(res, 202)
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result })
  const params = isObject(message.params) ? message.params : {}
  if (method === "initialize") return send(res, 200, reply({ protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "openflow", version: "1" } }))
  if (method === "ping") return send(res, 200, reply({}))
  if (method === "tools/list") return send(res, 200, reply({ tools: handler.list() }))
  if (method !== "tools/call") return send(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${method}` } })
  const name = String(params.name)
  const args = (isObject(params.arguments) ? params.arguments : {}) as Record<string, Json>
  await stream(res, async (gone) => {
    const { text, failed } = await handler.call(name, args, gone)
    return reply({ content: [{ type: "text", text }], ...(failed ? { isError: true } : {}) })
  })
}

export async function listen(token: string, handler: Handler): Promise<{ url: string; close(): Promise<void> }> {
  const expected = digest(`Bearer ${token}`)
  let host = ""
  const server = createServer((req, res) => {
    // Another name for this address, or a page in a browser, is not the provider we started.
    if (req.headers.host !== host || req.headers.origin !== undefined) return send(res, 403)
    if (!timingSafeEqual(digest(req.headers.authorization ?? ""), expected)) return send(res, 401)
    answer(req, res, handler).catch(() => { if (res.headersSent) res.destroy(); else send(res, 500) })
  })
  server.requestTimeout = 0
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  server.unref()
  const address = server.address() as { port: number }
  host = `127.0.0.1:${address.port}`
  return {
    url: `http://${host}/mcp`,
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}
