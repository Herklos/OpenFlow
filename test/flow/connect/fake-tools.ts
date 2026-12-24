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
]

export function callTool(name: string, args: Args, log?: string): Record<string, unknown> | "never" {
  if (log) appendFileSync(log, `${name}\n`)
  if (name === "slow_write") return "never"
  if (name === "one_text") return { content: [{ type: "text", text: '{"a":1}' }] }
  if (name === "broken") return { isError: true, content: [{ type: "text", text: `no such page ${process.env.TOKEN ?? ""}` }] }
  if (name === "ask") return { resultType: "input_required", inputRequests: { q: { method: "elicitation/create", params: { message: "which folder?" } } } }
  return { structuredContent: { args }, content: [] }
}
