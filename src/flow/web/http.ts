// Replies, errors and bounded request bodies.
import type { IncomingMessage, ServerResponse } from "node:http"
import type { Problem } from "../types.ts"
import type { ErrorPayload } from "./contract.ts"

export const SECURITY = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
}

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly next?: string
  readonly problems?: Problem[]
  readonly writes?: ErrorPayload["writes"]
  readonly field?: string
  constructor(status: number, code: string, message: string, extra: { next?: string; problems?: Problem[]; writes?: ErrorPayload["writes"]; field?: string } = {}) {
    super(message)
    this.status = status
    this.code = code
    this.next = extra.next
    this.problems = extra.problems
    this.writes = extra.writes
    this.field = extra.field
  }
}

export type Reply = { status: number; body: unknown }
export const ok = (body: unknown): Reply => ({ status: 200, body })

export function errorReply(error: HttpError): Reply {
  const body: ErrorPayload = { error: error.code, message: error.message, next: error.next, problems: error.problems, writes: error.writes, field: error.field }
  return { status: error.status, body }
}

function writeJson(res: ServerResponse, reply: Reply): void {
  const text = JSON.stringify(reply.body)
  res.writeHead(reply.status, { ...SECURITY, "Content-Type": "application/json; charset=utf-8", "Content-Length": String(Buffer.byteLength(text)) })
  if (res.req.method === "HEAD") res.flushHeaders()
  else res.write(text)
}

export function sendJson(res: ServerResponse, reply: Reply): void {
  writeJson(res, reply)
  res.end()
}

const DRAIN_MS = 5_000

/**
 * A reply to a request whose body is still arriving. The whole reply goes out now, but the connection closes only once
 * the body has arrived, or after a few seconds: closing under a caller that still sends resets the connection, and the
 * caller sees that instead of the reply.
 */
export function sendJsonAndDrain(req: IncomingMessage, res: ServerResponse, reply: Reply): void {
  writeJson(res, reply)
  const done = () => {
    clearTimeout(timer)
    res.end()
  }
  const timer = setTimeout(done, DRAIN_MS).unref()
  req.once("end", done).once("close", done).resume()
}

const tooLarge = () => new HttpError(413, "too_large", "The request body is too large.")

/** A JSON object body of at most `limit` bytes. */
export async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase()
  if (type !== "application/json") throw new HttpError(415, "unsupported_type", "Send the body as application/json.")
  if (Number(req.headers["content-length"] ?? 0) > limit) throw tooLarge()
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > limit) throw tooLarge()
    chunks.push(chunk)
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { throw new HttpError(400, "invalid_json", "The body is not JSON.") }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "invalid_body", "The body must be a JSON object.")
  return value as Record<string, unknown>
}
