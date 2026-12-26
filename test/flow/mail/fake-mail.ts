// A stand-in for a mail server over MCP: a JSON file holds the mailbox, so that a test or a person can
// add messages to it. `search` and `read` only read, `send` writes, `mark` does not say which it does.
import { appendFileSync, readFileSync } from "node:fs"
import { createInterface } from "node:readline"

const box = process.argv[2]!
const TOOLS = [
  { name: "search", description: "the newest messages of a folder", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { folder: { type: "string" }, since: { type: "string" } } } },
  { name: "read", description: "one message", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "send", description: "sends a message", annotations: { readOnlyHint: false }, inputSchema: { type: "object", properties: { to: { type: "string" }, subject: { type: "string" }, text: { type: "string" } } } },
  { name: "mark", description: "marks a message" },
]

type Message = { id: string; folder?: string; from: string; subject: string; text: string }
const messages = (): Message[] => JSON.parse(readFileSync(box, "utf8")) as Message[]
const send = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)

function call(name: string, args: Record<string, string>): object {
  appendFileSync(`${box}.calls`, `${name} ${JSON.stringify(args)}\n`)
  if (name === "search") return { structuredContent: { messages: messages().filter((m) => (m.folder ?? "inbox") === (args.folder ?? "inbox")).map(({ id, from, subject }) => ({ id, from, subject })) } }
  if (name === "read") {
    const found = messages().find((m) => m.id === args.id)
    return found ? { structuredContent: found } : { isError: true, content: [{ type: "text", text: `no message ${args.id}` }] }
  }
  return { structuredContent: { sent: true } }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line) as { id?: number; method: string; params: { name: string; arguments: Record<string, string> } }
  if (id === undefined) return
  if (method === "server/discover") return void send({ id, result: { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } })
  if (method === "tools/list") return void send({ id, result: { tools: TOOLS } })
  if (method === "tools/call") return void send({ id, result: call(params.name, params.arguments) })
  send({ id, error: { code: -32601, message: "Method not found" } })
})
