// Loopback servers, a project with connections, and a search of everything a run wrote.
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { after } from "node:test"
import { callTool, TOOLS } from "./fake-tools.ts"

export const FAKE = new URL("./fake-stdio.ts", import.meta.url).pathname

export type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: string }

export async function server(handle: (seen: Seen, res: ServerResponse) => void) {
  const requests: Seen[] = []
  const made = createServer((req, res) => {
    let body = ""
    req.on("data", (chunk) => { body += chunk })
    req.on("end", () => {
      const seen = { method: req.method!, url: req.url!, headers: req.headers, body }
      requests.push(seen)
      handle(seen, res)
    })
  })
  await new Promise<void>((done) => made.listen(0, "127.0.0.1", done))
  after(() => {
    made.closeAllConnections()
    made.close()
  })
  return { url: `http://127.0.0.1:${(made.address() as AddressInfo).port}`, requests }
}

export const json = (res: ServerResponse, value: unknown, status = 200, headers: Record<string, string> = {}) =>
  res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value))

/** An MCP server over HTTP, of the new revision or of the handshake one. */
export function mcpServer(mode: "new" | "old" | "sse" | "denied") {
  return server((seen, res) => {
    if (mode === "denied") return void res.writeHead(401).end("who are you")
    if (seen.method === "DELETE") return void res.writeHead(200).end()
    const { id, method, params } = JSON.parse(seen.body)
    const reply = (result: unknown, headers?: Record<string, string>) => {
      if (mode !== "sse") return void json(res, { jsonrpc: "2.0", id, result }, 200, headers)
      res.writeHead(200, { "content-type": "text/event-stream" })
      res.write(`: hello\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress" })}\n\n`)
      res.end(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\r\n\r\n`)
    }
    if (mode === "old") {
      if (method === "initialize") return reply({ protocolVersion: "2025-11-25", capabilities: {} }, { "mcp-session-id": "sess-1" })
      if (seen.headers["mcp-session-id"] !== "sess-1") return void res.writeHead(400).end("Bad Request: no session")
      if (id === undefined) return void res.writeHead(202).end()
    } else if (method === "server/discover") return reply({ supportedVersions: ["2026-07-28"] })
    if (method === "tools/list") return reply({ tools: TOOLS })
    const result = callTool(params.name, params.arguments)
    if (result !== "never") reply(result)
  })
}

/** Every file under `dir` as one text. */
export function everything(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "latin1"))
    .join("\n")
}

/** The value in none of the forms it could be written in. */
export function absent(text: string, secret: string) {
  const forms = [secret, JSON.stringify(secret).slice(1, -1), Buffer.from(secret).toString("base64").replace(/=+$/, ""), Buffer.from(`user:${secret}`).toString("base64").slice(8, -4), encodeURIComponent(secret)]
  for (const form of forms) assert.ok(!text.includes(form), `found the secret as ${form}`)
}
