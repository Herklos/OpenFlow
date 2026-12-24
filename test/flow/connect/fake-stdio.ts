// A stdio MCP server that behaves, or misbehaves, as its first argument says.
import { spawn } from "node:child_process"
import { writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import { callTool, TOOLS } from "./fake-tools.ts"

const [mode = "new", note] = process.argv.slice(2)
const token = process.env.TOKEN ?? ""
const send = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)

// What a careless server prints: the token, split over two writes.
process.stderr.write(`starting with ${token.slice(0, 4)}`)
setTimeout(() => process.stderr.write(`${token.slice(4)}\n`), 20)

if (mode === "die") setTimeout(() => { process.stderr.write(`fatal: bad token ${token}\n`); process.exit(3) }, 60)
if (mode === "tree") {
  const child = spawn("sleep", ["60"], { stdio: "ignore" })
  writeFileSync(note!, `${process.pid} ${child.pid}`)
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line) as { id?: number; method: string; params?: Record<string, never> }
  // An answer to our own ping has no method.
  if (mode === "die" || mode === "hang" || mode === "tree" || id === undefined || method === undefined) return
  if (mode === "garbage") return void process.stdout.write("Listening on port 3000\n")
  if (mode === "flood") {
    const chunk = "x".repeat(1024 * 1024)
    for (let i = 0; i < 7; i++) process.stdout.write(chunk)
    return
  }
  const old = mode === "old" || mode === "deaf"
  if (method === "server/discover") {
    if (mode === "deaf") return
    if (old) return send({ id, error: { code: -32601, message: "Method not found" } })
    return send({ id, result: { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } })
  }
  if (method === "initialize") {
    if (!old) return send({ id, error: { code: -32601, message: "no handshake here" } })
    send({ id: "s1", method: "ping" })
    return send({ id, result: { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "fake", version: "1" } } })
  }
  if (!old && !params?.["_meta"]) return send({ id, error: { code: -32602, message: "no _meta" } })
  if (method === "tools/list") {
    return send({ id, result: (params as { cursor?: string }).cursor ? { tools: TOOLS.slice(2) } : { tools: TOOLS.slice(0, 2), nextCursor: "2" } })
  }
  const call = params as unknown as { name: string; arguments: Record<string, unknown> }
  const result = callTool(call.name, call.arguments, note)
  if (result !== "never") send({ id, result })
})
