// Streamable HTTP: each message is a POST, answered with JSON or with a stream of events.
import { ConnectError } from "../error.ts"
import { open, readBody } from "../request.ts"
import { answer, MAX_TOTAL, readMessage, type Message } from "./wire.ts"

export type Posted = { status: number; session?: string; reply?: Message; text: string }

export type HttpOptions = { url: URL; headers: Record<string, string>; signal: AbortSignal; timeoutMs: number }

async function events(response: Response, id: Message["id"], asked: (m: Message) => Promise<unknown>): Promise<Message | undefined> {
  const decoder = new TextDecoder()
  let buffer = ""
  let data: string[] = []
  let total = 0
  // Leaving the loop cancels the stream.
  for await (const chunk of response.body ?? []) {
    total += chunk.length
    if (total > MAX_TOTAL) throw new ConnectError("too_large", "the server sent more than 20 MB", false)
    buffer += decoder.decode(chunk, { stream: true })
    const lines = buffer.split(/\r\n|\r|\n/)
    buffer = lines.pop()!
    for (const line of lines) {
      if (line.startsWith("data:")) data.push(line.slice(line.startsWith("data: ") ? 6 : 5))
      if (line !== "" || !data.length) continue
      const text = data.join("\n")
      data = []
      if (!text.trim()) continue
      const message = readMessage(text)
      if (message.method === undefined && message.id === id) return message
      if (message.method !== undefined && message.id !== undefined) await asked(answer(message))
    }
  }
}

export async function post(options: HttpOptions, message: Message, extra: Record<string, string>): Promise<Posted> {
  const { url, signal, timeoutMs } = options
  const headers = { ...options.headers, "content-type": "application/json", accept: "application/json, text/event-stream", ...extra }
  const opened = await open({ url, method: "POST", headers, body: JSON.stringify(message), signal, timeoutMs, pinned: true })
  const { response } = opened
  try {
    const status = response.status
    const session = response.headers.get("mcp-session-id") ?? undefined
    if (status >= 300 && status < 400) throw new ConnectError("redirect_refused", `${url.origin}${url.pathname} redirects: write its final address as the url`, false)
    const expects = message.id !== undefined && message.method !== undefined
    if (response.ok && expects && /^text\/event-stream/i.test(response.headers.get("content-type") ?? "")) {
      const reply = await events(response, message.id, (m) => post(options, m, extra))
      if (!reply) throw new ConnectError("mcp_closed", "the server closed the stream before it answered")
      return { status, session, reply, text: "" }
    }
    const text = (await readBody(response)).toString("utf8")
    let reply: Message | undefined
    if (expects) {
      try { reply = readMessage(text) } catch (e) { if (response.ok) throw e }
    }
    return { status, session, reply, text }
  } catch (e) {
    throw opened.fail(e)
  } finally {
    opened.done()
  }
}

export async function endSession(options: HttpOptions, headers: Record<string, string>): Promise<void> {
  try {
    const response = await fetch(options.url, { method: "DELETE", headers: { ...options.headers, ...headers }, redirect: "manual", signal: AbortSignal.timeout(2000) })
    await response.body?.cancel()
  } catch { /* the session expires by itself */ }
}
