// What both transports and both revisions of the Model Context Protocol share.
import { isObject } from "../../def/expr-eval.ts"
import type { Json } from "../../types.ts"
import { parseAnswer } from "../answer.ts"
import { ConnectError } from "../error.ts"

export const REVISION = "2026-07-28"
export const OLD_REVISION = "2025-11-25"
/** Errors only a server of the new revision sends: with one of them there is nothing to fall back to. */
export const NEW_ERRORS = [-32020, -32021, -32022]
/** One message, and everything a server may send while one call is open. */
export const MAX_MESSAGE = 5 * 1024 * 1024
export const MAX_TOTAL = 20 * 1024 * 1024

export type Message = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: Record<string, Json>; result?: Json; error?: { code: number; message: string; data?: Json } }

export const clientInfo = { name: "openflow", version: "1" }

export const meta = (): Record<string, Json> => ({
  "io.modelcontextprotocol/protocolVersion": REVISION,
  "io.modelcontextprotocol/clientInfo": clientInfo,
  "io.modelcontextprotocol/clientCapabilities": {},
})

export function readMessage(text: string): Message {
  let value: unknown
  try { value = parseAnswer(text) } catch { /* refused below */ }
  const message = value as Message
  if (!value || typeof value !== "object" || Array.isArray(value) || message.jsonrpc !== "2.0") {
    throw new ConnectError("mcp_protocol", "the server sent something that is not a JSON-RPC message (a stdio server must write its own logs to stderr)", false)
  }
  return message
}

/** The client offers no capability, so a request of the server is only answered, never acted on. */
export function answer(request: Message): Message {
  if (request.method === "ping") return { jsonrpc: "2.0", id: request.id, result: {} }
  return { jsonrpc: "2.0", id: request.id, error: { code: -32601, message: "not supported by this client" } }
}

/** A header value that is not plain text is sent as `=?base64?...?=`. */
export function headerValue(value: string): string {
  if (/^[\x21-\x7E]([\x20-\x7E]*[\x21-\x7E])?$/.test(value) && !value.startsWith("=?base64?")) return value
  return value === "" ? "" : `=?base64?${Buffer.from(value, "utf8").toString("base64")}?=`
}

/** The `Mcp-Param-*` headers of the arguments that the tool's input schema marks with `x-mcp-header`. */
export function paramHeaders(schema: Json | undefined, args: Json | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isObject(schema) || !isObject(schema.properties) || !isObject(args)) return out
  for (const [key, property] of Object.entries(schema.properties)) {
    const value = Object.hasOwn(args, key) ? args[key] : undefined
    if (!isObject(property) || value === undefined || value === null) continue
    const name = property["x-mcp-header"]
    if (typeof name === "string" && /^[A-Za-z0-9-]+$/.test(name) && typeof value !== "object") out[`Mcp-Param-${name}`] = headerValue(String(value))
    Object.assign(out, paramHeaders(property, value as Json))
  }
  return out
}

export function refused(error: NonNullable<Message["error"]>): ConnectError {
  const code = typeof error.code === "number" ? error.code : 0
  return new ConnectError("mcp_error", `the server refused: ${String(error.message).slice(0, 500)} (${code})`, code === -32603)
}
