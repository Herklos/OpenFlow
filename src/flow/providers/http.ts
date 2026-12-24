import { request as httpRequest, type IncomingMessage } from "node:http"
import { request as httpsRequest } from "node:https"

export type Target = { url: string; password?: string }
export class HttpError extends Error {
  readonly status: number
  readonly body: unknown
  constructor(status: number, body: unknown, message: string) {
    super(message)
    this.name = "HttpError"
    this.status = status
    this.body = body
  }
}

// node:http, not fetch: fetch gives up after 300 s without response headers, and a session wait is longer than that.
function open(target: Target, method: string, path: string, body: unknown, signal?: AbortSignal): Promise<IncomingMessage> {
  const url = new URL(target.url.replace(/\/+$/, "") + path)
  const payload = body === undefined ? undefined : JSON.stringify(body)
  const headers: Record<string, string | number> = {}
  if (target.password) headers.authorization = `Basic ${Buffer.from(`opencode:${target.password}`).toString("base64")}`
  if (payload !== undefined) Object.assign(headers, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) })
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, { method, headers, signal, agent: false }, resolve)
    req.on("error", reject)
    req.end(payload)
  })
}

async function read(res: IncomingMessage): Promise<string> {
  res.setEncoding("utf8")
  let text = ""
  for await (const chunk of res) text += chunk
  return text
}

const parse = (text: string): unknown => {
  if (!text) return undefined
  try { return JSON.parse(text) } catch { return text }
}

export async function call<T = any>(target: Target, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await open(target, method, path, body, signal)
  const value = parse(await read(res))
  const status = res.statusCode ?? 0
  if (status >= 200 && status < 300) return value as T
  const detail = typeof value === "string" ? value : JSON.stringify(value ?? "")
  throw new HttpError(status, value, `opencode ${method} ${path.split("?")[0]} answered ${status}: ${detail.slice(0, 300)}`)
}

/** Server-sent events. Resolves once the stream is open; `close` ends it. */
export async function subscribe(target: Target, path: string, onData: (event: any) => void): Promise<{ close(): void }> {
  const stop = new AbortController()
  const res = await open(target, "GET", path, undefined, stop.signal)
  if (res.statusCode !== 200) {
    res.destroy()
    throw new HttpError(res.statusCode ?? 0, undefined, `opencode event stream answered ${res.statusCode}`)
  }
  res.setEncoding("utf8")
  let buffer = ""
  res.on("error", () => {})
  res.on("data", (chunk: string) => {
    buffer += chunk
    for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
      const data = buffer.slice(0, end).split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n")
      buffer = buffer.slice(end + 2)
      if (!data) continue
      try { onData(JSON.parse(data)) } catch { /* a broken event or a handler error must not end the stream */ }
    }
  })
  return { close: () => { stop.abort(); res.destroy() } }
}
