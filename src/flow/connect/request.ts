// One HTTP exchange: bounded, cancellable, and with redirects that never carry credentials elsewhere.
import { ConnectError } from "./error.ts"

export const MAX_BODY = 5 * 1024 * 1024
const MAX_REDIRECTS = 5
/** Failures that happen before anything of the request has left. */
const UNSENT = /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|ERR_TLS|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO)/

export type Exchange = {
  url: URL
  method: string
  headers: Record<string, string>
  body?: string | FormData | Uint8Array<ArrayBuffer>
  signal: AbortSignal
  timeoutMs: number
  /** With a connection: a redirect off the origin is refused. Without one it is followed bare. */
  pinned: boolean
}

export const place = (url: URL) => url.origin + url.pathname

function checkHeaders(headers: Record<string, string>): void {
  for (const [name, value] of Object.entries(headers)) {
    // fetch's own message would quote the value.
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) throw new ConnectError("invalid_header", `"${name}" is not a header name`, false)
    if (!/^[\t\x20-\x7E\x80-\xFF]*$/.test(value)) throw new ConnectError("invalid_header", `the value of the header "${name}" holds a line break or a character a header cannot carry`, false)
  }
}

function networkError(e: unknown, url: URL, timedOut: boolean, signal: AbortSignal, timeoutMs: number): ConnectError {
  if (e instanceof ConnectError) return e
  if (signal.aborted) return new ConnectError("aborted", "stopped")
  if (timedOut) return new ConnectError("timeout", `${place(url)} did not answer within ${timeoutMs} ms`)
  const cause = (e as { cause?: { code?: string; message?: string } }).cause
  const why = cause?.code ?? cause?.message ?? (e as Error).message
  return new ConnectError(UNSENT.test(cause?.code ?? "") ? "unreachable" : "network", `cannot ${UNSENT.test(cause?.code ?? "") ? "reach" : "finish the request to"} ${place(url)}: ${why}`)
}

/** `fetch` with a time limit. The caller reads the body and then calls `done`. */
export async function open(exchange: Exchange): Promise<{ response: Response; url: URL; fail: (e: unknown) => ConnectError; done: () => void }> {
  const { signal, timeoutMs, pinned, method } = exchange
  let { url, headers } = exchange
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), timeoutMs)
  const done = () => clearTimeout(timer)
  const fail = (e: unknown) => {
    done()
    return networkError(e, url, deadline.signal.aborted, signal, timeoutMs)
  }
  try {
    checkHeaders(headers)
    for (let hop = 0; ; hop++) {
      const response = await fetch(url, { method, headers, body: exchange.body, redirect: "manual", signal: AbortSignal.any([signal, deadline.signal]) })
      const location = response.headers.get("location")
      // A write is never sent a second time, so its redirect is an answer like any other.
      if (![301, 302, 303, 307, 308].includes(response.status) || !location || (method !== "GET" && method !== "HEAD")) return { response, url, fail, done }
      await response.body?.cancel()
      if (hop >= MAX_REDIRECTS) throw new ConnectError("redirect_refused", `${place(url)} redirects more than ${MAX_REDIRECTS} times`, false)
      const next = new URL(location, url)
      if (next.protocol !== "http:" && next.protocol !== "https:") throw new ConnectError("redirect_refused", `${place(url)} redirects to a ${next.protocol} address`, false)
      if (next.origin !== url.origin) {
        if (pinned) throw new ConnectError("redirect_refused", `${place(url)} redirects to ${next.origin}; a connection stays on its own origin`, false)
        headers = {}
      }
      next.username = next.password = ""
      url = next
    }
  } catch (e) {
    throw fail(e)
  }
}

export async function readBody(response: Response, max = MAX_BODY): Promise<Buffer> {
  const tooLarge = () => new ConnectError("too_large", `the answer is larger than ${max / 1024 / 1024} MB`, false)
  if (Number(response.headers.get("content-length") ?? 0) > max) {
    await response.body?.cancel()
    throw tooLarge()
  }
  const parts: Buffer[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.length
    if (size > max) throw tooLarge()
    parts.push(Buffer.from(chunk))
  }
  return Buffer.concat(parts)
}
