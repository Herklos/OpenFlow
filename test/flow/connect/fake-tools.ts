// The tools both fake MCP servers offer.
import { appendFileSync } from "node:fs"

type Args = Record<string, unknown>

export const TOOLS = [
  { name: "echo", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { text: { type: "string" }, n: { type: "number" }, region: { type: "string", "x-mcp-header": "Region" } }, required: ["text"] } },
  { name: "add_note", description: "writes a note", inputSchema: { type: "object", properties: { title: { type: "string" } } } },
  { name: "one_text", annotations: { readOnlyHint: true } },
  { name: "broken", annotations: { readOnlyHint: true } },
  { name: "ask", annotations: { readOnlyHint: true } },
  { name: "slow_write" },
  { name: "files", annotations: { readOnlyHint: true } },
]

export function callTool(name: string, args: Args, log?: string): Record<string, unknown> | "never" {
  if (log) appendFileSync(log, `${name}\n`)
  if (name === "slow_write") return "never"
  if (name === "one_text") return { content: [{ type: "text", text: '{"a":1}' }] }
  if (name === "broken") return { isError: true, content: [{ type: "text", text: `no such page ${process.env.TOKEN ?? ""}` }] }
  if (name === "files") return { content: [
    { type: "text", text: "a chart" }, { type: "image", data: Buffer.from([137, 80, 78, 71, 0]).toString("base64"), mimeType: "image/png" },
    { type: "resource", resource: { uri: "file:///a/r%C3%A9sum%C3%A9.txt", mimeType: "text/plain", text: `inside ${process.env.TOKEN ?? ""}` } },
    { type: "resource", resource: { uri: "file:///b/..", blob: "AAE=" } }, { type: "resource_link", uri: "https://example.test/more", name: "more" },
  ] }
  if (name === "ask") return { resultType: "input_required", inputRequests: { q: { method: "elicitation/create", params: { message: "which folder?" } } } }
  return { structuredContent: { args }, content: [] }
}
